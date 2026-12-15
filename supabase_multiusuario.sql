-- ============================================================================
--  Huella — migración a MULTIUSUARIO (paso 1: datos separados por usuario)
-- ============================================================================
--  Corré este script UNA vez en Supabase → SQL Editor → New query, DESPUÉS de
--  haber corrido supabase_sync_schema.sql (es idempotente: repetirlo no rompe).
--
--  Qué hace:
--   1. Agrega `user_id` a todas las tablas y deja TODO lo que ya existe a nombre
--      del usuario cuyo email pongas abajo (el dueño actual de los datos).
--   2. `user_id` se completa solo con el usuario logueado (default auth.uid()).
--   3. La clave primaria pasa a ser (user_id, id): cada usuario tiene sus propios
--      ids (las cuentas por defecto son 1, 2, 3 para todos). Las claves únicas
--      (configuración, días trabajados, suscripciones push) también son por usuario.
--   4. Reemplaza la política "cualquier usuario logueado ve todo" por
--      "cada uno ve y escribe sólo lo suyo" (RLS). Sin sesión no se ve nada.
--
--  ANTES de correrlo: publicá la versión nueva de la app (la anterior sube con
--  otra clave y dejaría de sincronizar hasta actualizarse). Después de correrlo,
--  corré supabase_multiusuario_prueba.sql para comprobar el aislamiento.
--
--  ⚠ NO abras el registro de usuarios nuevos hasta completar los pasos de
--  avisos push por usuario: las Edge Functions todavía leen los datos de todos.
-- ============================================================================

do $migracion$
declare
  -- ✏️  PONÉ ACÁ el email con el que iniciás sesión (el dueño de los datos actuales).
  dueno_email constant text := 'TU-EMAIL';

  dueno uuid;
  t text;
  pk_actual text;
  pol text;
  tablas constant text[] := array[
    'cuentas','transacciones','tarjetas','deudas_tarjetas','inversiones',
    'prestamos','presupuestos','suscripciones','metas_ahorro','configuracion',
    'compras_tarjeta','dias_trabajados','proyectos','tareas','recordatorios',
    'notas','habitos','habito_registros','previsiones'
  ];
begin
  select id into dueno from auth.users where email = dueno_email;
  if dueno is null then
    raise exception 'No existe un usuario con el email "%". Editá dueno_email arriba (Authentication → Users).', dueno_email;
  end if;

  -- 1) user_id en todas las tablas (incluida la de suscripciones push).
  foreach t in array tablas || array['push_subscriptions'] loop
    execute format('alter table public.%I add column if not exists user_id uuid', t);
    execute format('update public.%I set user_id = %L where user_id is null', t, dueno);
    execute format('alter table public.%I alter column user_id set default auth.uid()', t);
    execute format('alter table public.%I alter column user_id set not null', t);
  end loop;

  -- 2) Clave primaria (user_id, id) en las tablas que se sincronizan.
  foreach t in array tablas loop
    if not exists (
      select 1 from pg_constraint
      where conrelid = format('public.%I', t)::regclass and contype = 'p' and array_length(conkey, 1) = 2
    ) then
      select conname into pk_actual from pg_constraint
        where conrelid = format('public.%I', t)::regclass and contype = 'p';
      if pk_actual is not null then
        execute format('alter table public.%I drop constraint %I', t, pk_actual);
      end if;
      execute format('alter table public.%I add primary key (user_id, id)', t);
    end if;
  end loop;

  -- 3) Claves únicas por usuario (antes eran globales).
  alter table public.configuracion   drop constraint if exists configuracion_clave_key;
  alter table public.dias_trabajados drop constraint if exists dias_trabajados_fecha_key;
  alter table public.push_subscriptions drop constraint if exists push_subscriptions_endpoint_key;
  if not exists (select 1 from pg_constraint where conname = 'configuracion_usuario_clave_key') then
    alter table public.configuracion add constraint configuracion_usuario_clave_key unique (user_id, clave);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'dias_trabajados_usuario_fecha_key') then
    alter table public.dias_trabajados add constraint dias_trabajados_usuario_fecha_key unique (user_id, fecha);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'push_subscriptions_usuario_endpoint_key') then
    alter table public.push_subscriptions add constraint push_subscriptions_usuario_endpoint_key unique (user_id, endpoint);
  end if;

  -- 4) Seguridad por fila: cada usuario sólo ve y escribe lo suyo.
  foreach t in array tablas || array['push_subscriptions'] loop
    execute format('alter table public.%I enable row level security', t);
    -- Borra CUALQUIER otra política (las permisivas se suman y abrirían los datos a todos).
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', pol, t);
    end loop;
    execute format(
      'create policy "usuario_propio" on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      t
    );
  end loop;

  raise notice 'Listo: todos los datos existentes quedaron a nombre de % (%).', dueno_email, dueno;
end
$migracion$;
