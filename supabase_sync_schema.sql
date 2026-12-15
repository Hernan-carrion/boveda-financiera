-- ============================================================================
--  Bóveda Financiera — esquema de sincronización para Supabase (PostgreSQL)
-- ============================================================================
--  Corré este script una sola vez en:  Supabase → SQL Editor → New query.
--
--  ⚠ Este script crea el modelo de UN SOLO USUARIO. Para varios usuarios (cada uno
--  ve sólo lo suyo) corré después supabase_multiusuario.sql y comprobalo con
--  supabase_multiusuario_prueba.sql.
--
--  Modelo de UN SOLO USUARIO: el `id` es el mismo id autoincremental que genera
--  Dexie en el navegador y se usa como PRIMARY KEY para que `upsert` funcione
--  (inserta si no existe, actualiza si ya está).
--
--  `last_updated` (texto ISO 8601) viaja en cada fila para resolver conflictos
--  por fecha en el futuro (eventual consistency).
--
--  Los tipos de fecha se guardan como TEXT porque la app los maneja como
--  strings ISO (new Date().toISOString()).
-- ============================================================================

create table if not exists public.cuentas (
  id           bigint primary key,
  nombre       text,
  tipo         text,
  moneda       text,
  saldo        double precision default 0,
  last_updated text
);

create table if not exists public.transacciones (
  id           bigint primary key,
  cuenta_id    bigint,
  tipo         text,
  monto        double precision default 0,
  moneda       text,
  categoria    text,
  descripcion  text,
  fecha        text,
  reintegrable boolean default false,
  reintegrado  boolean default false,
  eliminado    boolean default false,
  last_updated text
);

-- Alta de columnas nuevas si la tabla ya existía de una versión anterior.
alter table public.transacciones add column if not exists reintegrable boolean default false;
alter table public.transacciones add column if not exists reintegrado  boolean default false;
alter table public.transacciones add column if not exists eliminado    boolean default false;
-- Previsión que cumplió este movimiento (y su mes si se repite): borrarlo la reabre.
alter table public.transacciones add column if not exists prevision_id      bigint;
alter table public.transacciones add column if not exists prevision_periodo text;

create table if not exists public.tarjetas (
  id              bigint primary key,
  nombre          text,
  dia_cierre      integer,
  dia_vencimiento integer,
  limite          double precision default 0,
  moneda          text,
  last_updated    text
);

create table if not exists public.deudas_tarjetas (
  id           bigint primary key,
  tarjeta_id   bigint,
  periodo      text,
  monto_total  double precision default 0,
  monto_pagado double precision default 0,
  estado       text,
  last_updated text
);

create table if not exists public.inversiones (
  id                bigint primary key,
  nombre            text,
  tipo              text,
  capital_inicial   double precision default 0,
  moneda            text,
  estado            text,
  cotizacion_compra double precision,
  costo_ars         double precision,
  fecha             text,
  last_updated      text
);

-- Borrado lógico: un borrado físico no se sincroniza (la sync sólo hace upsert).
alter table public.inversiones add column if not exists eliminado boolean default false;

create table if not exists public.prestamos (
  id                bigint primary key,
  persona           text,
  tipo              text,
  monto             double precision default 0,
  moneda            text,
  estado            text,
  fecha_prestamo    text,
  cotizacion_origen double precision,
  cotizacion_cierre double precision,
  fecha_devolucion  text,
  devoluciones      jsonb,
  last_updated      text
);

alter table public.prestamos add column if not exists devoluciones jsonb;

-- ----- Módulos PRO -----

create table if not exists public.presupuestos (
  id           bigint primary key,
  categoria    text,
  monto_limite double precision default 0,
  moneda       text,
  mes          text,
  last_updated text
);

-- Borrado lógico: un borrado físico no se sincroniza (la sync sólo hace upsert).
alter table public.presupuestos add column if not exists eliminado boolean default false;

create table if not exists public.suscripciones (
  id                    bigint primary key,
  descripcion           text,
  monto                 double precision default 0,
  moneda                text,
  categoria             text,
  cuenta_id             bigint,
  dia_cobro             integer,
  activa                boolean default true,
  ultimo_cobro_periodo  text,
  ultimo_aviso_periodo  text,
  last_updated          text
);

alter table public.suscripciones add column if not exists ultimo_aviso_periodo text;
alter table public.suscripciones add column if not exists eliminado boolean default false;
alter table public.suscripciones add column if not exists descuenta_de_tarjeta boolean default false;

create table if not exists public.metas_ahorro (
  id             bigint primary key,
  nombre         text,
  monto_objetivo double precision default 0,
  moneda         text,
  color_hex      text,
  last_updated   text
);

alter table public.metas_ahorro add column if not exists eliminado boolean default false;

create table if not exists public.configuracion (
  id           bigint primary key,
  clave        text unique,
  valor        text,
  last_updated text
);

create table if not exists public.compras_tarjeta (
  id             bigint primary key,
  tarjeta_id     bigint,
  descripcion    text,
  monto_total    double precision default 0,
  cuotas_totales integer,
  periodo_inicio text,
  moneda         text,
  fecha          text,
  eliminado      boolean default false,
  last_updated   text
);

alter table public.compras_tarjeta add column if not exists eliminado boolean default false;

-- Calendario de la "cuenta sueldo" de referencia (no mueve plata real).
create table if not exists public.dias_trabajados (
  id           bigint primary key,
  fecha        text unique,
  turno        text,
  monto        double precision default 0,
  last_updated text
);

-- ----- "Vida" (Huella, fase 1): tareas, proyectos, recordatorios, notas -----

create table if not exists public.proyectos (
  id           bigint primary key,
  nombre       text,
  descripcion  text,
  color_hex    text,
  estado       text,
  eliminado    boolean default false,
  last_updated text
);

create table if not exists public.tareas (
  id                bigint primary key,
  titulo            text,
  descripcion       text,
  fecha_vencimiento text,
  prioridad         text,
  proyecto_id       bigint,
  estado            text,
  completada_en     text,
  eliminado         boolean default false,
  last_updated      text
);

create table if not exists public.recordatorios (
  id                 bigint primary key,
  titulo             text,
  categoria          text,
  fecha              text,
  repetir            text,
  dias_aviso         integer default 2,
  activo             boolean default true,
  ultimo_aviso_fecha text,
  ultimo_push_fecha  text,
  eliminado          boolean default false,
  last_updated       text
);

alter table public.recordatorios add column if not exists ultimo_push_fecha text;
-- Día original (29-31) cuando la fecha quedó recortada al fin de un mes corto.
alter table public.recordatorios add column if not exists dia_ancla integer;

create table if not exists public.notas (
  id           bigint primary key,
  texto        text,
  fijada       boolean default false,
  eliminado    boolean default false,
  last_updated text
);

-- ----- "Vida" (Huella, fase 2): hábitos -----

create table if not exists public.habitos (
  id           bigint primary key,
  nombre       text,
  color_hex    text,
  activo       boolean default true,
  eliminado    boolean default false,
  last_updated text
);

create table if not exists public.habito_registros (
  id           bigint primary key,
  habito_id    bigint,
  fecha        text,
  hecho        boolean default false,
  last_updated text
);

-- ----- Calendario de previsiones (gastos/ahorros/ingresos esperados) -----

create table if not exists public.previsiones (
  id           bigint primary key,
  tipo         text,
  titulo       text,
  fecha        text,
  monto        double precision default 0,
  moneda       text,
  repetir      text default 'ninguna',
  nota         text,
  cumplida     boolean default false,
  eliminado    boolean default false,
  last_updated text
);

-- Meses ("yyyy-MM") cuya ocurrencia ya se cumplió, para las previsiones que se repiten.
alter table public.previsiones add column if not exists cumplidas_meses jsonb;

-- ----- Notificaciones push de recordatorios -----
-- A diferencia de las demás tablas, esta NO se sincroniza con Dexie/local: es
-- pura infraestructura server-side. Guarda la suscripción Web Push (endpoint
-- + claves) que genera el navegador; la Edge Function send-recordatorios la
-- lee para saber a dónde mandar cada notificación. Sin `last_updated` porque
-- nada la sincroniza hacia atrás.
create table if not exists public.push_subscriptions (
  id         bigint generated always as identity primary key,
  endpoint   text unique not null,
  p256dh     text not null,
  auth       text not null,
  creado     timestamptz default now()
);

-- ============================================================================
--  SEGURIDAD (RLS) — REQUERIDO para que el sync pueda escribir
-- ----------------------------------------------------------------------------
--  Estas políticas dan a cada usuario autenticado acceso SÓLO a sus propias filas
--  (user_id = auth.uid()). Si todavía no corriste supabase_multiusuario.sql,
--  las tablas quedan cerradas para todos hasta que lo hagas. La `anon key` es pública —viaja dentro de la app y el
--  repo es público—: con ella sola no se puede leer ni escribir nada.
--
--  Antes de correr este bloque:
--    1. Authentication → Sign In / Providers → desactivá "Allow new users to
--       sign up", así tu usuario es el único que puede existir.
--    2. Creá tu usuario en Authentication → Users e iniciá sesión en la app
--       (Configuración → Sincronización) en CADA dispositivo: los que no
--       tengan sesión dejan de sincronizar (la app local sigue andando).
--    3. Redeployá la Edge Function send-recordatorios con su index.ts actual:
--       usa la service role key, que no pasa por RLS. Con el código viejo
--       (anon key) las notificaciones dejan de llegar.
--
--  Este bloque es idempotente: podés correrlo las veces que quieras.
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['cuentas','transacciones','tarjetas',
                           'deudas_tarjetas','inversiones','prestamos',
                           'presupuestos','suscripciones','metas_ahorro',
                           'configuracion','compras_tarjeta','dias_trabajados',
                           'proyectos','tareas','recordatorios','notas',
                           'habitos','habito_registros','previsiones',
                           'push_subscriptions']
  loop
    execute format('alter table public.%I enable row level security;', t);
    -- ⚠ Esta política dejaba que cualquier usuario con sesión viera TODO. Ya no se crea.
    execute format('drop policy if exists "boveda_rw" on public.%I;', t);
    -- Cada uno ve sólo lo suyo (requiere la columna user_id: ver supabase_multiusuario.sql).
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t and column_name = 'user_id'
    ) then
      execute format('drop policy if exists "usuario_propio" on public.%I;', t);
      execute format(
        'create policy "usuario_propio" on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());',
        t
      );
    end if;
  end loop;
end $$;
