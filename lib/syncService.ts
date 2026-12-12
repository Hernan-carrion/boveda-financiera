import type { Table } from "dexie";
import { bovedaDB, marcarTransaccionRemota, onEscrituraLocal } from "./db";
import { supabase as supabaseReal } from "./supabase";
import { clavePorUsuario } from "./usuarioLocal";
import {
  conciliarContadores,
  esMasNueva,
  estadoDeuda,
  filasAPullear,
  filasAPushear,
  resolverClavesUnicas,
  type FilaSync,
  type ResolucionClaves,
} from "./syncMerge";

/**
 * Motor de sincronización entre IndexedDB (Dexie) y Supabase.
 *
 * Cada usuario tiene sus datos: en Supabase la clave primaria es
 * (`user_id`, `id`). El `id` local se sube tal cual y `user_id` lo completa la
 * nube con el usuario de la sesión (`default auth.uid()`); la seguridad por fila
 * (RLS) hace que cada uno sólo lea y escriba lo suyo. `upsert` inserta o
 * actualiza por esa clave.
 *
 * Reconciliación fila por fila con `last_updated` (lo sella solo cada
 * escritura local, ver lib/db.ts): un push sólo sube las filas más nuevas que
 * las de la nube y un pull sólo aplica las más nuevas que las locales. Así un
 * dispositivo desactualizado ya no pisa lo que otro cargó después. Los saldos
 * de las cuentas son la excepción: si dos dispositivos los movieron, se
 * concilian sumando las diferencias (ver `resolverSaldo`).
 *
 * Los saldos de las cuentas y los montos de los resúmenes de tarjeta se
 * concilian por diferencia (CONTADORES); el mismo día / marca de hábito /
 * clave de configuración creado en dos dispositivos se unifica en el id de la
 * nube (CLAVES_UNICAS).
 *
 * Limitaciones conocidas:
 *  - La comparación usa el reloj de cada dispositivo: con la hora muy
 *    desfasada, un empate de fechas puede resolverse a favor del equivocado.
 *  - Dos dispositivos que crean sin conexión el resumen de tarjeta de un mismo
 *    período (mismo tarjeta_id + periodo, ids distintos) dejan dos filas: no
 *    hay clave única que las junte ni forma de borrarlas (la sync sólo hace
 *    upsert).
 */

const TABLAS = [
  "cuentas",
  "transacciones",
  "tarjetas",
  "deudas_tarjetas",
  "inversiones",
  "prestamos",
  "presupuestos",
  "suscripciones",
  "metas_ahorro",
  "configuracion",
  "compras_tarjeta",
  "dias_trabajados",
  "proyectos",
  "tareas",
  "recordatorios",
  "notas",
  "habitos",
  "habito_registros",
  "previsiones",
] as const;

export type TablaSync = (typeof TABLAS)[number];

/**
 * Tablas con campos que se mueven por diferencia (un saldo, los montos de un
 * resumen de tarjeta): si dos dispositivos los cambian a la vez no gana el más
 * nuevo, se suman los dos cambios (ver `conciliarContadores`).
 */
const CONTADORES = {
  cuentas: ["saldo"],
  deudas_tarjetas: ["monto_total", "monto_pagado"],
} as const;
type TablaConContadores = keyof typeof CONTADORES;
const esContador = (t: string): t is TablaConContadores => t in CONTADORES;

/**
 * Filas con una clave "natural" única (un día, una marca de hábito, una clave
 * de configuración) que dos dispositivos pueden crear con ids distintos: se
 * unifican en el id de la nube (ver `resolverClavesUnicas`).
 */
const CLAVES_UNICAS: Partial<Record<TablaSync, string[]>> = {
  dias_trabajados: ["fecha"],
  habito_registros: ["habito_id", "fecha"],
  configuracion: ["clave"],
};

// Cliente de la nube. Es un `let` sólo para que los tests puedan reemplazarlo
// por una nube falsa (ver lib/syncService.test.ts); en la app nunca cambia.
let supabase = supabaseReal;

export function __usarSupabaseDePrueba(cliente: unknown): void {
  supabase = cliente as typeof supabaseReal;
}

/** Hay una sesión de Supabase Auth iniciada en este dispositivo. */
async function haySesion(): Promise<boolean> {
  try {
    const r = await supabase?.auth?.getSession();
    return !!r?.data?.session;
  } catch {
    return false;
  }
}

export interface SyncResult {
  ok: boolean;
  message: string;
  detail?: string;
  porTabla?: Record<string, number>;
  /** Saldos que se movieron en dos dispositivos a la vez y se conciliaron. */
  conflictos?: number;
}

const SIN_CONFIG: SyncResult = {
  ok: false,
  message:
    "Falta configurar Supabase. Definí NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY en .env.local.",
};

/* ----------------------------- Saldo base ----------------------------- */

/**
 * Último saldo en el que este dispositivo y la nube estuvieron de acuerdo,
 * por cuenta. Es el punto en común que permite sumar las diferencias cuando
 * los dos lados movieron el saldo. Vive en localStorage (es por dispositivo).
 */
const BASE_CLAVE = "boveda_sync_saldo_base";
/** Una por usuario: dos cuentas en el mismo dispositivo no comparten saldos base. */
const baseKey = () => clavePorUsuario(BASE_CLAVE);
type Bases = Record<string, number>;

const claveBase = (tabla: TablaConContadores, id: number, campo: string) =>
  tabla === "cuentas" ? String(id) : `${tabla}:${id}:${campo}`;

function fijarBases(tabla: TablaConContadores, id: number, fila: FilaSync, bases: Bases): void {
  for (const campo of CONTADORES[tabla]) bases[claveBase(tabla, id, campo)] = Number(fila[campo] ?? 0);
}

/** Campos que dependen de los contadores y hay que recalcular al conciliarlos. */
function derivados(tabla: TablaConContadores, valores: Record<string, number>): Record<string, unknown> {
  return tabla === "deudas_tarjetas"
    ? { estado: estadoDeuda(valores.monto_total ?? 0, valores.monto_pagado ?? 0) }
    : {};
}

function leerBases(): Bases {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(baseKey()) ?? "{}") as Bases;
  } catch {
    return {};
  }
}

function guardarBases(bases: Bases): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(baseKey(), JSON.stringify(bases));
  } catch {
    /* almacenamiento no disponible: se vuelve a decidir por fecha */
  }
}

/**
 * Olvida los saldos base de este dispositivo. Se usa después de restaurar un
 * respaldo: sin punto en común conocido, la sync decide por fecha y no suma
 * la diferencia del respaldo encima del saldo de la nube.
 */
export function olvidarSaldosBase(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(baseKey());
  } catch {
    /* almacenamiento no disponible */
  }
}

/* ------------------------------- Lectura ------------------------------ */

/** Saca el dueño (`user_id`) de una fila de la nube antes de usarla en la base local. */
function sinDueno(fila: FilaSync): FilaSync {
  if (!("user_id" in fila)) return fila;
  const resto = { ...fila };
  delete resto.user_id;
  return resto;
}

/** Clave de conflicto de los upsert: cada usuario tiene sus propios ids. */
const CONFLICTO = "user_id,id";

/** Lee una tabla entera de la nube, paginando (PostgREST corta en 1000 filas). */
async function leerNube(tabla: string, columnas: string): Promise<FilaSync[]> {
  if (!supabase) return [];
  const PAGINA = 1000;
  const filas: FilaSync[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await supabase
      .from(tabla)
      .select(columnas)
      .order("id")
      .range(desde, desde + PAGINA - 1);
    if (error) throw new Error(`[${tabla}] ${error.message}`);
    // `user_id` es sólo de la nube (a quién pertenece la fila): en la base local no existe.
    const pagina = ((data ?? []) as unknown as FilaSync[]).map(sinDueno);
    filas.push(...pagina);
    if (pagina.length < PAGINA) break;
  }
  return filas;
}

/* -------------------------------- Push -------------------------------- */

/**
 * Sube las filas con un solo upsert; si falla (ej: una fila choca con una
 * restricción única de la nube) reintenta fila por fila para que una sola
 * fila mala no frene a las demás de la tabla.
 */
async function subirFilas(
  tabla: string,
  filas: FilaSync[],
): Promise<{ subidas: FilaSync[]; falla?: string }> {
  if (!supabase) return { subidas: [] };
  const lote = await supabase.from(tabla).upsert(filas, { onConflict: CONFLICTO });
  if (!lote.error) return { subidas: filas };
  if (filas.length === 1) return { subidas: [], falla: `[${tabla}] ${lote.error.message}` };

  const subidas: FilaSync[] = [];
  let falla: string | undefined;
  for (const fila of filas) {
    const r = await supabase.from(tabla).upsert(fila, { onConflict: CONFLICTO });
    if (r.error) falla ??= `[${tabla}] ${r.error.message}`;
    else subidas.push(fila);
  }
  return { subidas, falla };
}

/** Qué filas con contadores hay que subir, conciliándolas con la nube. */
async function contadoresASubir(
  tabla: TablaConContadores,
  locales: FilaSync[],
  nube: FilaSync[],
  bases: Bases,
  resultado: { conflictos: number },
): Promise<FilaSync[]> {
  const nubePorId = new Map(nube.map((n) => [n.id as number, n]));
  const subir: FilaSync[] = [];

  for (const local of locales) {
    const id = local.id as number;
    const remota = nubePorId.get(id);
    if (!remota) {
      subir.push(local);
      continue;
    }

    const r = conciliarContadores(local, remota, [...CONTADORES[tabla]], (c) => bases[claveBase(tabla, id, c)]);
    switch (r.accion) {
      case "nada":
        fijarBases(tabla, id, local, bases);
        if (esMasNueva(local.last_updated, remota.last_updated)) subir.push(local);
        break;
      case "subir":
        subir.push(local);
        break;
      case "bajar":
        break; // lo trae el pull
      case "ambos": {
        // Se conservan los dos cambios: lo de la nube + lo que cambió acá. La
        // base pasa a ser el valor de la nube sobre el que se sumó, así un
        // push fallido no vuelve a sumar la diferencia dos veces.
        resultado.conflictos += 1;
        fijarBases(tabla, id, remota, bases);
        const cambios = { ...r.valores, ...derivados(tabla, r.valores) };
        await bovedaDB.table(tabla).update(id, cambios);
        subir.push({ ...local, ...cambios, last_updated: new Date().toISOString() });
        break;
      }
      case "fecha":
        if (esMasNueva(local.last_updated, remota.last_updated)) subir.push(local);
        break;
    }
  }
  return subir;
}

/**
 * Sube a Supabase las filas locales que son más nuevas que las de la nube (o
 * que la nube no tiene). Cada tabla se sube por separado y una que falle (ej:
 * todavía no corriste el schema SQL más nuevo) no frena a las demás — mejor
 * sincronizar lo que se pueda que no sincronizar nada.
 */
export async function pushToCloud(): Promise<SyncResult> {
  if (!supabase) return SIN_CONFIG;

  const porTabla: Record<string, number> = {};
  const errores: string[] = [];
  const resultado = { conflictos: 0 };
  const bases = leerBases();
  const conSesion = await haySesion();
  const now = new Date().toISOString();

  for (const tabla of TABLAS) {
    try {
      const locales = (await bovedaDB.table(tabla).toArray()) as FilaSync[];
      if (locales.length === 0) {
        porTabla[tabla] = 0;
        continue;
      }

      const conContadores = esContador(tabla);
      const columnas = conContadores ? ["id", "last_updated", ...CONTADORES[tabla]].join(",") : "id,last_updated";
      const nube = await leerNube(tabla, columnas);
      const aSubir = conContadores
        ? await contadoresASubir(tabla, locales, nube, bases, resultado)
        : filasAPushear(locales, new Map(nube.map((n) => [n.id as number, n.last_updated ?? null])));

      if (aSubir.length === 0) {
        porTabla[tabla] = 0;
        continue;
      }

      const conSello: FilaSync[] = aSubir.map((f) => ({
        ...f,
        last_updated: f.last_updated ?? now,
      }));
      const { subidas, falla } = await subirFilas(tabla, conSello);

      if (conContadores) for (const f of subidas) fijarBases(tabla, f.id as number, f, bases);
      porTabla[tabla] = subidas.length;
      if (falla) throw new Error(falla);
    } catch (err) {
      errores.push(pistaError(err, conSesion));
    }
  }
  guardarBases(bases);

  if (errores.length === 0) {
    return {
      ok: true,
      message: "Sincronizado correctamente (subida a la nube).",
      porTabla,
      conflictos: resultado.conflictos,
    };
  }
  return {
    ok: false,
    message: `Subida parcial: fallaron ${errores.length} de ${TABLAS.length} tablas.`,
    // Sin sesión fallan todas las tablas por lo mismo: un solo mensaje claro.
    detail: !conSesion && errores.some((e) => e.includes("Iniciá sesión")) ? SESION_CERRADA : errores.join(" · "),
    porTabla,
    conflictos: resultado.conflictos,
  };
}

const SESION_CERRADA =
  "Tu sesión se cerró. Iniciá sesión de nuevo: tus datos están guardados en este dispositivo y se suben al entrar.";

/** Traduce errores frecuentes a algo accionable. */
function pistaError(err: unknown, conSesion = true): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (!conSesion && /row-level security|permission denied|jwt|not authorized|unauthorized/i.test(msg)) {
    return `${msg} — Iniciá sesión en Configuración → Sincronización: la nube sólo acepta tu cuenta.`;
  }
  if (/row-level security/i.test(msg)) {
    return `${msg} — Falta correr el bloque de políticas RLS de supabase_sync_schema.sql en el SQL Editor de Supabase.`;
  }
  if (/Invalid path specified/i.test(msg)) {
    return `${msg} — NEXT_PUBLIC_SUPABASE_URL debe ser la Project URL (https://xxx.supabase.co), sin /rest/v1.`;
  }
  if (/could not find the table|schema cache/i.test(msg)) {
    return `${msg} — Correspondé a una tabla nueva de la app: corré (o volvé a correr) supabase_sync_schema.sql completo en el SQL Editor de Supabase.`;
  }
  return msg;
}

/* -------------------------------- Pull -------------------------------- */

/**
 * Aplica filas de la nube con `bulkPut` (marcadas como escritura remota). Si
 * el lote falla —ej: la misma marca de hábito creada en dos dispositivos con
 * distinto id choca con el índice único— reintenta fila por fila para que una
 * sola no frene al resto. Devuelve cuántas no se pudieron aplicar.
 */
async function aplicarFilas(tbl: Table, filas: FilaSync[]): Promise<number> {
  const escribir = (lote: FilaSync[]) =>
    bovedaDB.transaction("rw", tbl, async () => {
      marcarTransaccionRemota();
      await tbl.bulkPut(lote as never[]);
    });

  try {
    await escribir(filas);
    return 0;
  } catch {
    let omitidas = 0;
    for (const fila of filas) {
      try {
        await escribir([fila]);
      } catch {
        omitidas += 1;
      }
    }
    return omitidas;
  }
}

/** Qué filas con contadores de la nube hay que aplicar, conciliándolas con lo local. */
async function contadoresABajar(
  tabla: TablaConContadores,
  locales: Map<number, FilaSync>,
  nube: FilaSync[],
  bases: Bases,
  resultado: { conflictos: number },
): Promise<FilaSync[]> {
  const aplicar: FilaSync[] = [];

  for (const remota of nube) {
    const id = remota.id as number;
    const local = locales.get(id);
    if (!local) {
      aplicar.push(remota);
      fijarBases(tabla, id, remota, bases);
      continue;
    }

    const r = conciliarContadores(local, remota, [...CONTADORES[tabla]], (c) => bases[claveBase(tabla, id, c)]);
    switch (r.accion) {
      case "nada":
        fijarBases(tabla, id, remota, bases);
        if (filasAPullear(new Map([[id, local]]), [remota]).length > 0) aplicar.push(remota);
        break;
      case "bajar":
        aplicar.push(remota);
        fijarBases(tabla, id, remota, bases);
        break;
      case "subir":
        break; // lo sube el push
      case "ambos":
        resultado.conflictos += 1;
        fijarBases(tabla, id, remota, bases);
        await bovedaDB.table(tabla).update(id, { ...r.valores, ...derivados(tabla, r.valores) });
        break;
      case "fecha":
        if (filasAPullear(new Map([[id, local]]), [remota]).length > 0) {
          aplicar.push(remota);
          fijarBases(tabla, id, remota, bases);
        }
        break;
    }
  }
  return aplicar;
}

/**
 * Aplica la resolución de claves naturales: borra las filas locales que
 * pierden y deja las que ganan con el id de la nube. Va marcada como escritura
 * remota (no dispara el auto-push); si hubo filas reasignadas, la sync las
 * sube después porque se cuentan como conflicto.
 */
async function aplicarResolucionClaves(
  tbl: Table,
  res: ResolucionClaves,
  resultado: { conflictos: number },
): Promise<void> {
  const ids = [...res.borrarLocales, ...res.reasignar.map((r) => r.desde)];
  if (ids.length === 0) return;
  await bovedaDB.transaction("rw", tbl, async () => {
    marcarTransaccionRemota();
    await tbl.bulkDelete(ids);
    if (res.reasignar.length > 0) await tbl.bulkPut(res.reasignar.map((r) => r.fila) as never[]);
  });
  resultado.conflictos += res.reasignar.length;
}

/**
 * Baja de Supabase las filas que son más nuevas que las locales (o que no
 * existen acá) y las aplica con `bulkPut`. Con `forzar` reemplaza TODO lo
 * local por lo de la nube (botón "Forzar descarga"). Igual que `pushToCloud`,
 * una tabla que falle no frena la descarga de las demás.
 */
export async function pullFromCloud(
  opciones: { forzar?: boolean } = {},
): Promise<SyncResult> {
  if (!supabase) return SIN_CONFIG;
  const forzar = opciones.forzar === true;

  const porTabla: Record<string, number> = {};
  const errores: string[] = [];
  const resultado = { conflictos: 0 };
  const bases = leerBases();
  const conSesion = await haySesion();
  let nubeVacia = true;

  for (const tabla of TABLAS) {
    try {
      const nube = await leerNube(tabla, "*");
      if (nube.length > 0) nubeVacia = false;
      if (nube.length === 0) {
        porTabla[tabla] = 0;
        continue;
      }

      const tbl = bovedaDB.table(tabla);
      const locales = new Map(
        ((await tbl.toArray()) as FilaSync[]).map((f) => [f.id as number, f]),
      );
      const conContadores = esContador(tabla);
      let aplicar =
        conContadores && !forzar
          ? await contadoresABajar(tabla, locales, nube, bases, resultado)
          : filasAPullear(locales, nube, forzar);

      if (conContadores && forzar) for (const n of nube) fijarBases(tabla, n.id as number, n, bases);

      const claves = CLAVES_UNICAS[tabla];
      if (claves) {
        const res = resolverClavesUnicas(claves, locales, nube, aplicar, forzar);
        aplicar = res.aplicar;
        await aplicarResolucionClaves(tbl, res, resultado);
      }

      const omitidas = aplicar.length > 0 ? await aplicarFilas(tbl, aplicar) : 0;
      porTabla[tabla] = aplicar.length - omitidas;
      if (omitidas > 0) {
        throw new Error(
          `[${tabla}] ${omitidas} fila(s) chocan con un dato igual cargado en otro dispositivo y no se pudieron aplicar.`,
        );
      }
    } catch (err) {
      errores.push(pistaError(err, conSesion));
    }
  }
  guardarBases(bases);

  if (errores.length === 0) {
    if (!conSesion && nubeVacia) {
      // Con la nube cerrada a anónimos las lecturas vuelven vacías, sin error.
      return {
        ok: true,
        message:
          "La nube no devolvió ningún dato. Si ya la cerraste a usuarios anónimos, iniciá sesión en Configuración → Sincronización.",
        porTabla,
        conflictos: resultado.conflictos,
      };
    }
    return {
      ok: true,
      message: "Sincronizado correctamente (descarga desde la nube).",
      porTabla,
      conflictos: resultado.conflictos,
    };
  }
  return {
    ok: false,
    message: `Descarga parcial: fallaron ${errores.length} de ${TABLAS.length} tablas.`,
    detail: errores.join(" · "),
    porTabla,
    conflictos: resultado.conflictos,
  };
}

/* ============================================================================
 *  Sync resiliente: cola offline, realtime y actualización al volver a la app
 * ========================================================================== */

const COLA_CLAVE = "boveda_sync_pendiente";
const colaKey = () => clavePorUsuario(COLA_CLAVE);

function hayPushPendiente(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(colaKey()) === "1";
  } catch {
    return false;
  }
}

function marcarPushPendiente(pendiente: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (pendiente) window.localStorage.setItem(colaKey(), "1");
    else window.localStorage.removeItem(colaKey());
  } catch {
    /* almacenamiento no disponible */
  }
}

/**
 * Push con cola offline: si falla por falta de red deja una marca en
 * localStorage y reintenta solo cuando vuelve la conexión (`online`).
 */
export async function pushConCola(): Promise<SyncResult> {
  if (!supabase) return SIN_CONFIG;

  const r = await pushToCloud();
  if (r.ok) {
    marcarPushPendiente(false);
    return r;
  }

  const offline =
    typeof navigator !== "undefined" && navigator.onLine === false;
  const errorDeRed = /fetch|network|Failed to fetch|load failed/i.test(
    r.detail ?? r.message,
  );

  if (offline || errorDeRed) {
    marcarPushPendiente(true);
    return {
      ...r,
      message:
        "Sin conexión: los cambios quedaron en cola y se subirán al volver la red.",
    };
  }
  return r;
}

let autoSyncIniciado = false;
let canalRealtime: ReturnType<NonNullable<typeof supabase>["channel"]> | null =
  null;

/**
 * Arranca la sincronización automática:
 *  1. Reintento de la cola offline pendiente.
 *  2. Suscripción realtime (WebSocket) a cambios remotos → pull + callback.
 *  3. Pull al volver a la app (pestaña visible, foco o reconexión): el
 *     WebSocket se suspende con la app en segundo plano y es justo cuando un
 *     dispositivo queda desactualizado y después pisa datos más nuevos.
 *  4. Auto-push en tiempo real: cualquier escritura local (de cualquier
 *     tabla, sea por una acción de `lib/actions.ts` o un CRUD directo de una
 *     página) dispara un push a los pocos milisegundos, sin que el usuario
 *     tenga que tocar el botón "Subir a la nube".
 *
 * OJO: a propósito NO hace un pull inicial acá — eso le toca al que llama,
 * y tiene que esperarlo (`await pullFromCloud()`) ANTES de generar cualquier
 * escritura local propia (ej. cobrar una suscripción vencida al abrir la
 * app). Si el pull inicial corriera en paralelo con esa escritura, el
 * estado viejo de la nube podía pisarla antes de que el auto-push la subiera.
 *
 * Es idempotente: llamarla varias veces no duplica listeners.
 */
export function startAutoSync(
  onRemoteChange?: () => void,
  onAutoPushResult?: (r: SyncResult) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  if (!supabase) return () => {};
  if (autoSyncIniciado) return () => {};
  autoSyncIniciado = true;

  const cliente = supabase;

  // 1: drenaje de la cola offline pendiente de una sesión anterior
  if (hayPushPendiente()) void pushConCola();

  // 2/3: cualquier cambio remoto, o volver a la app, dispara un pull. Si el
  // pull concilió saldos movidos en dos dispositivos, se suben ya mismo.
  let pullPendiente: ReturnType<typeof setTimeout> | null = null;
  const programarPull = () => {
    if (pullPendiente) clearTimeout(pullPendiente);
    pullPendiente = setTimeout(() => {
      void pullFromCloud().then((r) => {
        if (r.ok) onRemoteChange?.();
        if ((r.conflictos ?? 0) > 0) void pushConCola();
      });
    }, 400);
  };

  canalRealtime = cliente.channel("boveda-sync");
  for (const tabla of TABLAS) {
    canalRealtime.on(
      "postgres_changes",
      { event: "*", schema: "public", table: tabla },
      programarPull,
    );
  }
  canalRealtime.subscribe();

  const alVolverOnline = () => {
    if (hayPushPendiente()) void pushConCola();
    programarPull();
  };
  const alVolverALaApp = () => {
    if (document.visibilityState === "visible") programarPull();
  };
  window.addEventListener("online", alVolverOnline);
  window.addEventListener("focus", programarPull);
  document.addEventListener("visibilitychange", alVolverALaApp);

  // 4: auto-push — cualquier escritura local dispara un push (con un
  // pequeño debounce para agrupar ráfagas de escrituras, ej. cargar varios
  // movimientos seguidos, sin pisar la cola offline si estamos sin red).
  // Las escrituras que vienen de un pull no lo disparan (ver db.ts).
  let autoPushPendiente: ReturnType<typeof setTimeout> | null = null;
  const programarAutoPush = () => {
    if (autoPushPendiente) clearTimeout(autoPushPendiente);
    autoPushPendiente = setTimeout(() => {
      void pushConCola().then((r) => {
        // Una fila que choca con una clave única de la nube (ej: el mismo día
        // cargado en otro dispositivo) se resuelve bajando primero.
        if (!r.ok && /duplicate key|unique constraint/i.test(r.detail ?? "")) programarPull();
        onAutoPushResult?.(r);
      });
    }, 700);
  };
  const quitarListenerEscritura = onEscrituraLocal(programarAutoPush);

  // Cleanup
  return () => {
    window.removeEventListener("online", alVolverOnline);
    window.removeEventListener("focus", programarPull);
    document.removeEventListener("visibilitychange", alVolverALaApp);
    if (pullPendiente) clearTimeout(pullPendiente);
    if (autoPushPendiente) clearTimeout(autoPushPendiente);
    quitarListenerEscritura();
    if (canalRealtime) {
      void cliente.removeChannel(canalRealtime);
      canalRealtime = null;
    }
    autoSyncIniciado = false;
  };
}

export { hayPushPendiente };
