import Dexie, { type EntityTable, type Transaction } from "dexie";

/**
 * Base de datos local (IndexedDB) de Bóveda Financiera.
 * La app es Local-First; la sincronización con Supabase es opcional.
 *
 * `last_updated` (ISO) está en todas las tablas para resolver conflictos de
 * sincronización a futuro (eventual consistency). El `id` autoincremental local
 * se usa como clave primaria también en Supabase (modelo de un solo usuario).
 */

export type Moneda = "ARS" | "USD";

/** Campo común de sincronización presente en todas las tablas. */
export interface Sincronizable {
  last_updated?: string; // ISO string
}

export type TipoCuenta = "efectivo" | "digital" | "banco";

export interface Cuenta extends Sincronizable {
  id?: number;
  nombre: string;
  tipo: TipoCuenta;
  moneda: Moneda;
  saldo: number;
}

export type TipoTransaccion =
  | "ingreso"
  | "egreso"
  | "prestamo"
  | "devolucion";

export interface Transaccion extends Sincronizable {
  id?: number;
  cuenta_id: number;
  tipo: TipoTransaccion;
  monto: number;
  moneda: Moneda;
  categoria: string;
  descripcion: string;
  fecha: string; // ISO string
  /** El gasto se lo van a reintegrar (obra social, laburo, un amigo…). */
  reintegrable?: boolean;
  /** Ya cobré el reintegro (se generó el ingreso compensatorio). */
  reintegrado?: boolean;
  /**
   * Borrado lógico: la fila sigue existiendo (para que el borrado se pueda
   * sincronizar con un upsert normal) pero se excluye de todas las vistas y
   * cálculos. La UI nunca borra físicamente un movimiento.
   */
  eliminado?: boolean;
  /**
   * Si este movimiento cumplió una previsión (a mano o por conciliación
   * automática), cuál: así borrar el movimiento la vuelve a dejar pendiente.
   */
  prevision_id?: number | null;
  /** Mes ("yyyy-MM") de la ocurrencia cumplida, para las previsiones que se repiten. */
  prevision_periodo?: string | null;
}

export interface Tarjeta extends Sincronizable {
  id?: number;
  nombre: string;
  dia_cierre: number;
  dia_vencimiento: number;
  limite: number;
  moneda: Moneda;
}

export type EstadoDeuda = "pendiente" | "parcial" | "pagada";

export interface DeudaTarjeta extends Sincronizable {
  id?: number;
  tarjeta_id: number;
  periodo: string; // ej: "2026-09"
  monto_total: number;
  monto_pagado: number;
  estado: EstadoDeuda;
}

/**
 * Compra con tarjeta en N cuotas. Es el origen de verdad del plan de pagos:
 * al registrarla se reparte `monto_total` entre `cuotas_totales` períodos
 * consecutivos (desde `periodo_inicio`) y cada parte se suma al
 * `DeudaTarjeta.monto_total` de ese período — así el resumen de cada mes
 * futuro ya aparece calculado sin tener que cargar nada a mano.
 */
export interface CompraTarjeta extends Sincronizable {
  id?: number;
  tarjeta_id: number;
  descripcion: string;
  monto_total: number;
  cuotas_totales: number;
  /** Período ("yyyy-MM") de la primera cuota. */
  periodo_inicio: string;
  moneda: Moneda;
  fecha: string; // ISO string
  /**
   * Borrado lógico (mismo motivo que `Transaccion.eliminado`): editar o
   * eliminar una compra en cuotas revierte su reparto en `deudas_tarjetas`
   * (ver `editarCompraTarjeta`/`borrarCompraTarjeta` en lib/actions.ts) — un
   * borrado físico no sincroniza bien entre dispositivos.
   */
  eliminado?: boolean;
}

export type EstadoInversion = "activa" | "cerrada";

export interface Inversion extends Sincronizable {
  id?: number;
  nombre: string;
  tipo: string;
  capital_inicial: number;
  moneda: Moneda;
  estado: EstadoInversion;
  /** ARS por USD al momento de la compra (compras de dólares). */
  cotizacion_compra?: number;
  /** capital_inicial * cotizacion_compra — cuánto costó en ARS. */
  costo_ars?: number;
  fecha?: string; // ISO string
  /**
   * Borrado lógico (mismo motivo que `Transaccion.eliminado`): un borrado
   * físico no se sincroniza (la sync sólo hace upsert) y el próximo pull
   * resucitaría la fila. Leer con `leerInversiones()`.
   */
  eliminado?: boolean;
}

export type TipoPrestamo = "otorgado" | "recibido";
export type EstadoPrestamo = "abierto" | "devuelto";

/** Una devolución (total o parcial) de un préstamo. */
export interface DevolucionPrestamo {
  fecha: string; // ISO string
  /** En la moneda del préstamo. */
  monto: number;
  /** Cuenta que movió plata; ausente si se pagó "en especie" (ej: una compra en tarjeta). */
  cuenta_id?: number;
  /** Movimiento que generó en `transacciones` (para poder deshacerla). */
  transaccion_id?: number;
  /** Cotización del dólar (ARS/USD) ese día. */
  cotizacion?: number;
  nota?: string;
}

export interface Prestamo extends Sincronizable {
  id?: number;
  persona: string;
  tipo: TipoPrestamo;
  /** Monto ORIGINAL del préstamo; lo que falta devolver sale de restarle `devoluciones`. */
  monto: number;
  moneda: Moneda;
  estado: EstadoPrestamo;
  fecha_prestamo: string; // ISO string
  /** Cotización del dólar (ARS/USD) al dar/recibir el préstamo (null si se borró al editar). */
  cotizacion_origen?: number | null;
  /** Cotización del dólar (ARS/USD) de la última devolución, al saldarlo. */
  cotizacion_cierre?: number | null;
  /** Cuándo se saldó por completo (null si se reabrió al deshacer una devolución). */
  fecha_devolucion?: string | null; // ISO string
  /**
   * Devoluciones parciales. Los préstamos anteriores a esta función no la
   * tienen: si están "devueltos" cuentan como devueltos completos.
   */
  devoluciones?: DevolucionPrestamo[];
}

/** Límite de gasto mensual por categoría. */
export interface Presupuesto extends Sincronizable {
  id?: number;
  categoria: string;
  monto_limite: number;
  moneda: Moneda;
  mes: string; // "yyyy-MM"
  /** Borrado lógico: la sync sólo hace upsert, un borrado físico lo resucita otro dispositivo. */
  eliminado?: boolean;
}

/** Gasto recurrente que se cobra solo cada mes (Netflix, gym, alquiler…). */
export interface Suscripcion extends Sincronizable {
  id?: number;
  descripcion: string;
  monto: number;
  moneda: Moneda;
  categoria: string;
  cuenta_id: number;
  dia_cobro: number; // 1-31
  activa: boolean;
  /** Último período "yyyy-MM" en el que ya se generó el cobro automático. */
  ultimo_cobro_periodo?: string;
  /** Último período "yyyy-MM" en el que ya se avisó "se cobra en 2 días". */
  ultimo_aviso_periodo?: string;
  /**
   * La suscripción se debita de una cuenta propia pero en realidad la paga
   * otra persona (ej: la madre, dueña de las tarjetas), que lo compensa
   * cobrando menos cuando se le paga el resumen de la tarjeta. No cambia el
   * cobro automático ni los saldos: sólo alimenta la vista previa "total de
   * la tarjeta menos lo que me reintegran" de /tarjetas.
   */
  descuenta_de_tarjeta?: boolean;
  /**
   * Borrado lógico (mismo motivo que `Transaccion.eliminado`): un borrado
   * físico no se puede "subir" con upsert y un dispositivo desactualizado
   * podría resucitarla en el próximo sync.
   */
  eliminado?: boolean;
}

/** Objetivo de ahorro (Ej: "Moto 150cc", "Llantas Golf"). */
export interface MetaAhorro extends Sincronizable {
  id?: number;
  nombre: string;
  monto_objetivo: number;
  moneda: Moneda;
  color_hex: string;
  /** Borrado lógico (ver `Presupuesto.eliminado`). */
  eliminado?: boolean;
}

/** Pares clave/valor de configuración (ej: cotización manual del dólar). */
export interface Configuracion extends Sincronizable {
  id?: number;
  clave: string;
  valor: string;
}

export type TipoTurno = "ninguno" | "medio" | "completo";

/**
 * Registro de un día de trabajo (calendario de la "cuenta sueldo" de
 * referencia — no mueve plata real, sólo lleva la cuenta de cuánto sueldo
 * entra a Mercado Pago). Una fila por fecha; "ninguno" en vez de borrar la
 * fila cuando se desmarca un día, así el borrado también sincroniza bien.
 */
export interface DiaTrabajado extends Sincronizable {
  id?: number;
  fecha: string; // "yyyy-MM-dd", única
  turno: TipoTurno;
  /** Monto de ese día según la tarifa vigente al marcarlo (0 si "ninguno"). */
  monto: number;
}

/* ============================================================================
 *  "Vida" — tareas, proyectos, recordatorios y notas (Fase 1 de Huella)
 * ========================================================================== */

/** Agrupa tareas relacionadas bajo un mismo objetivo (ej: "Viaje a Bariloche"). */
export interface Proyecto extends Sincronizable {
  id?: number;
  nombre: string;
  descripcion?: string;
  color_hex: string;
  estado: "activo" | "archivado";
  eliminado?: boolean;
}

export type PrioridadTarea = "baja" | "media" | "alta";
export type EstadoTarea = "pendiente" | "hecha";

export interface Tarea extends Sincronizable {
  id?: number;
  titulo: string;
  descripcion?: string;
  /** "yyyy-MM-dd" — opcional, hay tareas sin fecha ("algún día"). */
  fecha_vencimiento?: string;
  prioridad: PrioridadTarea;
  proyecto_id?: number;
  estado: EstadoTarea;
  /** ISO — cuándo se marcó como hecha. */
  completada_en?: string;
  eliminado?: boolean;
}

export type RepeticionRecordatorio = "ninguna" | "mensual" | "anual";

/**
 * Recordatorio genérico (turnos, vencimientos de documentos, cumpleaños,
 * trámites…) — no mueve plata ni cuenta como transacción, a diferencia de
 * una suscripción. `fecha` es siempre la PRÓXIMA ocurrencia: si `repetir`
 * no es "ninguna", se recalcula sola una vez que pasa.
 */
export interface Recordatorio extends Sincronizable {
  id?: number;
  titulo: string;
  categoria: string;
  /** "yyyy-MM-dd" — próxima fecha en la que corresponde. */
  fecha: string;
  repetir: RepeticionRecordatorio;
  /** Con cuántos días de anticipación avisar. */
  dias_aviso: number;
  activo: boolean;
  /** Última fecha ("yyyy-MM-dd") para la que ya se avisó — evita repetir el toast. */
  ultimo_aviso_fecha?: string;
  /**
   * Última fecha ("yyyy-MM-dd") para la que ya se mandó la notificación push
   * — la escribe la Edge Function server-side (supabase/functions/send-
   * recordatorios), nunca el cliente. Campo separado de `ultimo_aviso_fecha`
   * a propósito: son dos mecanismos de aviso independientes (toast local vs.
   * push real) y no deben pisarse entre sí.
   */
  ultimo_push_fecha?: string;
  /**
   * Día del mes original (29, 30 o 31) cuando `fecha` quedó recortada al
   * último día de un mes corto — sin esto un "31 de cada mes" se corría al 28
   * tras febrero y ya no volvía. Sólo se guarda mientras la fecha está
   * recortada; si `fecha` no coincide con el ancla recortada (se editó a
   * mano) se ignora. `null` = descartada. Ver `diaAnclaVigente`.
   */
  dia_ancla?: number | null;
  eliminado?: boolean;
}

/** Nota rápida sin fecha ni proyecto — listas, ideas sueltas, lo que sea. */
export interface Nota extends Sincronizable {
  id?: number;
  texto: string;
  fijada: boolean;
  eliminado?: boolean;
}

/** Hábito a trackear día a día (Fase 2 de "Huella"). */
export interface Habito extends Sincronizable {
  id?: number;
  nombre: string;
  color_hex: string;
  activo: boolean;
  eliminado?: boolean;
}

/**
 * Marca de un hábito en un día puntual — una fila por (habito_id, fecha).
 * `hecho: false` en vez de borrar la fila cuando se desmarca un día, mismo
 * motivo que en el resto de la app: un borrado físico no sincroniza bien.
 */
export interface HabitoRegistro extends Sincronizable {
  id?: number;
  habito_id: number;
  fecha: string; // "yyyy-MM-dd"
  hecho: boolean;
}

export type TipoPrevision = "gasto" | "ahorro" | "ingreso" | "nota";
export type RepeticionPrevision = "ninguna" | "mensual" | "anual";

/**
 * Previsión del calendario: algo que se espera que pase en el futuro (un gasto,
 * un ahorro, un ingreso o una simple nota). No mueve plata ni toca saldos — es
 * sólo para ir viendo cómo viene el mes. Si `repetir` no es "ninguna", `fecha`
 * es la primera ocurrencia y las siguientes se calculan al mostrar el mes.
 */
export interface Prevision extends Sincronizable {
  id?: number;
  tipo: TipoPrevision;
  titulo: string;
  /** "yyyy-MM-dd" */
  fecha: string;
  /** 0 en las notas. */
  monto: number;
  moneda: Moneda;
  repetir: RepeticionPrevision;
  nota?: string;
  /** Ya pasó / ya se hizo. Sólo tiene sentido si no se repite. */
  cumplida?: boolean;
  /** Si se repite: los meses ("yyyy-MM") cuya ocurrencia ya se cumplió. */
  cumplidas_meses?: string[];
  eliminado?: boolean;
}

export const bovedaDB = new Dexie("BovedaFinancieraDB") as Dexie & {
  cuentas: EntityTable<Cuenta, "id">;
  transacciones: EntityTable<Transaccion, "id">;
  tarjetas: EntityTable<Tarjeta, "id">;
  deudas_tarjetas: EntityTable<DeudaTarjeta, "id">;
  inversiones: EntityTable<Inversion, "id">;
  prestamos: EntityTable<Prestamo, "id">;
  presupuestos: EntityTable<Presupuesto, "id">;
  suscripciones: EntityTable<Suscripcion, "id">;
  metas_ahorro: EntityTable<MetaAhorro, "id">;
  configuracion: EntityTable<Configuracion, "id">;
  compras_tarjeta: EntityTable<CompraTarjeta, "id">;
  dias_trabajados: EntityTable<DiaTrabajado, "id">;
  proyectos: EntityTable<Proyecto, "id">;
  tareas: EntityTable<Tarea, "id">;
  recordatorios: EntityTable<Recordatorio, "id">;
  notas: EntityTable<Nota, "id">;
  habitos: EntityTable<Habito, "id">;
  habito_registros: EntityTable<HabitoRegistro, "id">;
  previsiones: EntityTable<Prevision, "id">;
};

bovedaDB.version(1).stores({
  cuentas: "++id, nombre, tipo, moneda, saldo",
  transacciones:
    "++id, cuenta_id, tipo, monto, moneda, categoria, descripcion, fecha",
  tarjetas: "++id, nombre, dia_cierre, dia_vencimiento, limite, moneda",
  deudas_tarjetas:
    "++id, tarjeta_id, periodo, monto_total, monto_pagado, estado",
  inversiones: "++id, nombre, tipo, capital_inicial, moneda, estado",
  prestamos: "++id, persona, tipo, monto, moneda, estado, fecha_prestamo",
});

/**
 * v2 — cotizaciones y volatilidad cambiaria.
 * Los campos nuevos (cotizacion_compra, cotizacion_origen, cotizacion_cierre)
 * no se indexan, así que el esquema declarado no cambia; sólo migramos el
 * estado de préstamos "saldado" → "devuelto" para las filas existentes.
 */
bovedaDB
  .version(2)
  .stores({
    inversiones: "++id, nombre, tipo, capital_inicial, moneda, estado",
    prestamos: "++id, persona, tipo, monto, moneda, estado, fecha_prestamo",
  })
  .upgrade((tx) =>
    tx
      .table("prestamos")
      .toCollection()
      .modify((p: { estado?: string }) => {
        if (p.estado === "saldado") p.estado = "devuelto";
      }),
  );

/**
 * v3 — preparación para sincronización con Supabase.
 * Se indexa `last_updated` en todas las tablas para poder resolver conflictos
 * por fecha en el futuro (eventual consistency).
 */
bovedaDB.version(3).stores({
  cuentas: "++id, nombre, tipo, moneda, saldo, last_updated",
  transacciones:
    "++id, cuenta_id, tipo, monto, moneda, categoria, descripcion, fecha, last_updated",
  tarjetas:
    "++id, nombre, dia_cierre, dia_vencimiento, limite, moneda, last_updated",
  deudas_tarjetas:
    "++id, tarjeta_id, periodo, monto_total, monto_pagado, estado, last_updated",
  inversiones:
    "++id, nombre, tipo, capital_inicial, moneda, estado, last_updated",
  prestamos:
    "++id, persona, tipo, monto, moneda, estado, fecha_prestamo, last_updated",
});

/**
 * v4 — módulos PRO: presupuestos, suscripciones, metas de ahorro y
 * configuración (cotización manual del dólar). Además se indexa
 * `reintegrable` en transacciones para la vista "Por cobrar".
 */
bovedaDB.version(4).stores({
  transacciones:
    "++id, cuenta_id, tipo, monto, moneda, categoria, descripcion, fecha, reintegrable, last_updated",
  presupuestos: "++id, categoria, mes, moneda, last_updated",
  suscripciones:
    "++id, descripcion, categoria, cuenta_id, dia_cobro, activa, last_updated",
  metas_ahorro: "++id, nombre, moneda, last_updated",
  configuracion: "++id, &clave, last_updated",
});

/**
 * v5 — compras de tarjeta en cuotas (`compras_tarjeta`). El plan de pagos que
 * genera se refleja como filas de `deudas_tarjetas` por período; esa tabla no
 * cambia de esquema.
 */
bovedaDB.version(5).stores({
  compras_tarjeta:
    "++id, tarjeta_id, periodo_inicio, moneda, fecha, last_updated",
});

/**
 * v6 — borrado lógico de transacciones (`eliminado`). Permite editar o
 * eliminar un movimiento después de cargado sin romper la sincronización: un
 * borrado físico no se puede "subir" con upsert, uno lógico sí (es una fila
 * más que se actualiza).
 */
bovedaDB.version(6).stores({
  transacciones:
    "++id, cuenta_id, tipo, monto, moneda, categoria, descripcion, fecha, reintegrable, eliminado, last_updated",
});

/**
 * v7 — calendario de la "cuenta sueldo" (`dias_trabajados`): un día por
 * fecha, con el turno trabajado ("ninguno"/"medio"/"completo"). Es de
 * referencia — no mueve plata ni cuenta como una `cuenta` real.
 */
bovedaDB.version(7).stores({
  dias_trabajados: "++id, &fecha, turno, last_updated",
});

/**
 * v8 — borrado lógico de suscripciones (`eliminado`), mismo motivo que el
 * de transacciones (v6): editar/eliminar sin romper la sincronización.
 */
bovedaDB.version(8).stores({
  suscripciones:
    "++id, descripcion, categoria, cuenta_id, dia_cobro, activa, eliminado, last_updated",
});

/**
 * v9 — Fase 1 de "Huella": tareas, proyectos, recordatorios y notas. Primer
 * módulo que no es financiero — mismo patrón local-first + borrado lógico
 * que todo lo demás.
 */
bovedaDB.version(9).stores({
  proyectos: "++id, nombre, estado, eliminado, last_updated",
  tareas:
    "++id, proyecto_id, estado, prioridad, fecha_vencimiento, eliminado, last_updated",
  recordatorios:
    "++id, categoria, fecha, activo, eliminado, last_updated",
  notas: "++id, fijada, eliminado, last_updated",
});

/**
 * v10 — Fase 2 de "Huella": hábitos. `habito_registros` usa un índice
 * compuesto único `[habito_id+fecha]` para poder hacer upsert directo por
 * día sin tener que buscar primero.
 */
bovedaDB.version(10).stores({
  habitos: "++id, nombre, activo, eliminado, last_updated",
  habito_registros:
    "++id, habito_id, fecha, &[habito_id+fecha], hecho, last_updated",
});

/**
 * v11 — borrado lógico de compras en cuotas (`eliminado`), mismo motivo que
 * el de transacciones (v6) y suscripciones (v8): poder editar/eliminar una
 * compra con tarjeta cargada por error sin romper la sincronización.
 */
bovedaDB.version(11).stores({
  compras_tarjeta:
    "++id, tarjeta_id, periodo_inicio, moneda, fecha, eliminado, last_updated",
});

/**
 * v12 — calendario de previsiones (`previsiones`): gastos, ahorros, ingresos y
 * notas esperados a futuro, con borrado lógico como el resto.
 */
bovedaDB.version(12).stores({
  previsiones: "++id, fecha, tipo, eliminado, last_updated",
});

/**
 * Cuentas base que se crean la primera vez que se abre la app.
 */
/** Clave en `configuracion` para la cotización ARS/USD manual del usuario. */
export const CLAVE_COTIZACION_USD = "cotizacion_usd";
/**
 * Claves en `configuracion` de la cotización automática: "0" la apaga (por defecto
 * está prendida) y la fecha ISO de la última vez que se actualizó sola.
 */
export const CLAVE_COTIZACION_AUTO = "cotizacion_auto";
export const CLAVE_COTIZACION_ACTUALIZADA = "cotizacion_actualizada";
/** Clave en `configuracion` para el monto de sueldo precargado del botón "Cobrar sueldo". */
export const CLAVE_MONTO_SUELDO = "monto_sueldo";
/** Claves en `configuracion` para las tarifas por día de la cuenta sueldo. */
export const CLAVE_TARIFA_MEDIO_TURNO = "tarifa_medio_turno";
export const CLAVE_TARIFA_TURNO_COMPLETO = "tarifa_turno_completo";
/**
 * Claves en `configuracion` del sueldo diario automático del calendario:
 * "1"/"0" si los domingos cuentan, y un JSON con los días ("yyyy-MM-dd") sin sueldo.
 */
export const CLAVE_SUELDO_DOMINGOS = "sueldo_diario_domingos";
/** Desde qué día ("yyyy-MM-dd") se arrastra la diferencia entre lo que corresponde cobrar y lo cobrado. Vacío = apagado. */
export const CLAVE_SUELDO_ARRASTRE_DESDE = "sueldo_diario_arrastre_desde";
export const CLAVE_SUELDO_DIAS_LIBRES = "sueldo_diario_dias_libres";
/** JSON con los feriados ("yyyy-MM-dd") en los que sí se trabaja. */
export const CLAVE_SUELDO_FERIADOS_TRABAJADOS = "sueldo_diario_feriados_trabajados";

/**
 * Las filas iniciales llevan un timestamp "de época" a propósito: son valores
 * por defecto, no datos del usuario, así que en la sincronización tienen que
 * perder siempre contra lo que ya haya en la nube. Con la hora de hoy, un
 * dispositivo nuevo (ej: la PWA reinstalada) creería que sus cuentas en $0 son
 * más nuevas y pisaría las cuentas reales de la nube.
 */
const SELLO_INICIAL = "1970-01-01T00:00:00.000Z";

bovedaDB.on("populate", () => {
  // Ids fijos (1, 2, 3): las cuentas por defecto tienen que ser LAS MISMAS en
  // todos los dispositivos, o al sincronizar quedarían duplicadas.
  bovedaDB.cuentas.bulkAdd([
    { id: 1, nombre: "Efectivo Pesos", tipo: "efectivo", moneda: "ARS", saldo: 0, last_updated: SELLO_INICIAL },
    { id: 2, nombre: "Mercado Pago", tipo: "digital", moneda: "ARS", saldo: 0, last_updated: SELLO_INICIAL },
    { id: 3, nombre: "Efectivo Dólares", tipo: "efectivo", moneda: "USD", saldo: 0, last_updated: SELLO_INICIAL },
  ]);
  bovedaDB.configuracion.add({
    id: 1,
    clave: CLAVE_COTIZACION_USD,
    valor: "1000",
    last_updated: SELLO_INICIAL,
  });
});

/* ============================================================================
 *  Observación de escrituras locales — para el auto-push en tiempo real
 * ========================================================================== */

type ListenerEscritura = () => void;
const listenersEscrituraLocal = new Set<ListenerEscritura>();

/**
 * Suscribe una función que se dispara apenas se confirma (commit) cualquier
 * escritura en cualquier tabla de la app — sea por una función de
 * `lib/actions.ts` o un `bovedaDB.tabla.add/update/delete` directo desde una
 * página. `syncService` la usa para disparar el push a Supabase en tiempo
 * real sin tener que instrumentar cada mutación una por una.
 * Devuelve la función para desuscribirse.
 */
export function onEscrituraLocal(fn: ListenerEscritura): () => void {
  listenersEscrituraLocal.add(fn);
  return () => listenersEscrituraLocal.delete(fn);
}

function avisarEscrituraLocal() {
  for (const fn of listenersEscrituraLocal) fn();
}

let ultimoIdGenerado = 0;

/**
 * Id para una fila nueva: milisegundos × 1000 + un número al azar (~1,7×10¹⁵,
 * dentro del rango entero seguro de JavaScript y del bigint de Supabase).
 *
 * Con ids autoincrementales (1, 2, 3…) dos dispositivos que cargaban un
 * movimiento antes de sincronizarse generaban el MISMO id, y uno pisaba al
 * otro en la nube sin avisar. Con este id eso deja de pasar. Las filas
 * existentes conservan su id.
 */
function generarId(): number {
  const base = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  ultimoIdGenerado = base > ultimoIdGenerado ? base : ultimoIdGenerado + 1;
  return ultimoIdGenerado;
}

type TransaccionMarcable = Transaction & { __remota?: boolean };

/**
 * Marca la transacción de Dexie en curso como "escritura remota": lo que el
 * sync baja de la nube. Esas escrituras conservan el `last_updated` que traen
 * (no se sellan con la hora de hoy) y no disparan el auto-push. Hay que
 * llamarla DENTRO de un `bovedaDB.transaction(...)`.
 */
export function marcarTransaccionRemota() {
  const tx = Dexie.currentTransaction as TransaccionMarcable | null;
  if (tx) tx.__remota = true;
}

const esRemota = (tx: Transaction) => (tx as TransaccionMarcable).__remota === true;

// Se engancha una sola vez, a todas las tablas existentes, vía los hooks
// nativos de Dexie (creating/updating/deleting). `transaction.on("complete")`
// asegura que el aviso salga recién cuando el cambio ya quedó confirmado.
//
// Además cada escritura LOCAL sella `last_updated` sola: el sync compara fila
// por fila con ese timestamp para no pisar datos más nuevos de otro
// dispositivo. Antes sólo lo ponían algunas acciones — un cambio de saldo, por
// ejemplo, no cambiaba el timestamp y era indistinguible de una fila vieja.
for (const tabla of bovedaDB.tables) {
  tabla.hook("creating", (primKey, obj, transaction) => {
    if (esRemota(transaction)) return;
    const fila = obj as { last_updated?: string };
    if (!fila.last_updated) fila.last_updated = new Date().toISOString();
    transaction.on("complete", avisarEscrituraLocal);
    // Id único entre dispositivos para las filas nuevas (ver generarId).
    if (primKey === undefined) return generarId();
  });
  tabla.hook("updating", (mods, _key, _obj, transaction) => {
    if (esRemota(transaction)) return;
    transaction.on("complete", avisarEscrituraLocal);
    if (!("last_updated" in mods)) return { last_updated: new Date().toISOString() };
  });
  tabla.hook("deleting", (_key, _obj, transaction) => {
    if (esRemota(transaction)) return;
    transaction.on("complete", avisarEscrituraLocal);
  });
}

export default bovedaDB;
