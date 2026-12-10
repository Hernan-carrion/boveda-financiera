-- ============================================================================
--  Huella — prueba de aislamiento entre usuarios (no deja rastro)
-- ============================================================================
--  Corrélo en Supabase → SQL Editor DESPUÉS de supabase_multiusuario.sql.
--  Simula a un usuario "extraño" (que no existe) y comprueba que no ve ni puede
--  escribir nada de otro. Todo corre en una transacción que se deshace al final.
--  Si algo falla, el mensaje dice qué; si todo está bien termina con
--  "AISLAMIENTO OK".
-- ============================================================================

begin;

do $prueba$
declare
  dueno uuid := (select user_id from public.cuentas limit 1);
  extrano constant uuid := '00000000-0000-0000-0000-00000000dead';
  t text;
  n bigint;
  tablas constant text[] := array[
    'cuentas','transacciones','tarjetas','deudas_tarjetas','inversiones',
    'prestamos','presupuestos','suscripciones','metas_ahorro','configuracion',
    'compras_tarjeta','dias_trabajados','proyectos','tareas','recordatorios',
    'notas','habitos','habito_registros','previsiones','push_subscriptions'
  ];
begin
  if dueno is null then
    raise exception 'No hay cuentas cargadas: no hay nada que comprobar todavía.';
  end if;

  -- Actuar como un usuario logueado distinto del dueño.
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', extrano, 'role', 'authenticated')::text, true);

  -- 1) No ve ninguna fila de ninguna tabla.
  foreach t in array tablas loop
    execute format('select count(*) from public.%I', t) into n;
    if n <> 0 then
      raise exception 'FALLA: un usuario ajeno ve % fila(s) de %', n, t;
    end if;
  end loop;

  -- 2) No puede escribir filas a nombre de otro.
  begin
    insert into public.cuentas (id, user_id, nombre, tipo, moneda, saldo)
    values (999, dueno, 'intruso', 'efectivo', 'ARS', 0);
    raise exception 'FALLA: un usuario ajeno pudo insertar una cuenta a nombre del dueño';
  exception when insufficient_privilege or check_violation then
    null; -- esperado: la política lo rechaza
  end;

  -- 3) Sí puede crear lo suyo (con su propio user_id automático) y sólo él lo ve.
  insert into public.cuentas (id, nombre, tipo, moneda, saldo) values (1, 'Efectivo', 'efectivo', 'ARS', 0);
  select count(*) into n from public.cuentas;
  if n <> 1 then raise exception 'FALLA: el usuario ajeno debería ver sólo su cuenta, ve %', n; end if;

  -- 4) No puede modificar ni borrar lo del dueño (RLS lo filtra: 0 filas afectadas).
  update public.cuentas set saldo = -1 where user_id = dueno;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLA: un usuario ajeno modificó % cuenta(s) del dueño', n; end if;
  delete from public.cuentas where user_id = dueno;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLA: un usuario ajeno borró % cuenta(s) del dueño', n; end if;

  raise notice 'AISLAMIENTO OK: un usuario ajeno no ve, no modifica y no borra datos de otro.';
end
$prueba$;

rollback;
