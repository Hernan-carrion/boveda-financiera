import { monthKey, type MonthKey } from "./historical";
import { CATEGORIA_CAMBIO_DIVISA } from "./categorizer";
import type { Feriado } from "./feriados";
import { descuentoMensualPorMoneda, suscripcionesDescontables } from "./reintegroTarjeta";
import type {
  Cuenta,
  DeudaTarjeta,
  Moneda,
  Prevision,
  Suscripcion,
  Tarjeta,
  Transaccion,
  TipoPrevision,
} from "./db";

/**
 * Cálculo puro del calendario de previsiones: expande las previsiones (con sus
 * repeticiones), las suscripciones activas y los resúmenes de tarjeta a las
 * fechas de un mes, las agrupa por día y suma los totales. No toca IndexedDB
 * ni la red.
 *
 * Todas las fechas son strings "yyyy-MM-dd" y se arman a mano (sin `new Date`
 * con strings) para que la zona horaria nunca mueva un día.
 */

export const TIPOS_PREVISION: { tipo: TipoPrevision; label: string }[] = [
  { tipo: "gasto", label: "Gasto" },
  { tipo: "ahorro", label: "Ahorro" },
  { tipo: "ingreso", label: "Ingreso" },
  { tipo: "nota", label: "Nota" },
];

export const ETIQUETA_TIPO: Record<TipoPrevision, string> = {
  gasto: "Gasto",
  ahorro: "Ahorro",
  ingreso: "Ingreso",
  nota: "Nota",
};

/** Todo lo que alimenta al calendario, leído de la base. */
export interface DatosCalendario {
  previsiones: Prevision[];
  suscripciones: Suscripcion[];
  tarjetas: Tarjeta[];
  deudas: DeudaTarjeta[];
  /**
   * Si está, el calendario prevé solo un ingreso de sueldo por día de hoy en
   * adelante (ver `sueldoDiarioEnMes`).
   */
  sueldoDiario?: ConfigSueldoDiario;
  /** Feriados por fecha ("yyyy-MM-dd"): se muestran como notas del mes. */
  feriados?: Record<string, Feriado>;
  /**
   * Lo que ya se cobró de sueldo cada día ("yyyy-MM-dd" → pesos): se descuenta
   * del sueldo automático de ese día, así no se suma dos veces (ya está en la
   * cuenta). Ver `sueldoCobradoPorDia`.
   */
  sueldoCobradoPorDia?: Record<string, number>;
}

/** Cómo se prevé el sueldo automático de cada día. */
export interface ConfigSueldoDiario {
  /** Lo que se cobra por día trabajado (ARS). Sin monto no se prevé nada. */
  monto: number;
  /** Si los domingos también cuentan. */
  domingos: boolean;
  /** Días ("yyyy-MM-dd") sin sueldo porque no se trabaja. */
  diasLibres: string[];
  /** Feriados: por defecto no suman sueldo. */
  feriados: string[];
  /** Feriados en los que sí se trabaja (suman sueldo). */
  feriadosTrabajados: string[];
  /** Lo que vale un turno (medio día): el día se cobra en dos. */
  montoTurno?: number;
  /**
   * Días que se marcaron en la Cuenta sueldo como medio turno o turno completo
   * (fecha → lo que corresponde cobrar ese día). Mandan sobre la regla general:
   * un medio turno corresponde la mitad, y un día libre o feriado marcado como
   * trabajado cuenta.
   */
  diasMarcados?: Record<string, number>;
  /**
   * Si está, se lleva la cuenta corriente del sueldo desde ese día ("yyyy-MM-dd"):
   * lo cobrado de más hace descontar al día siguiente y lo cobrado de menos se suma.
   */
  arrastreDesde?: string;
  /** Ajuste que fija el saldo a un valor dado (+ a favor): se suma al saldo calculado por días y cobros. */
  ajuste?: number;
}

export interface Ocurrencia {
  /** Único dentro del mes: sirve de `key` en listas. */
  clave: string;
  fecha: string; // "yyyy-MM-dd"
  tipo: TipoPrevision;
  titulo: string;
  monto: number;
  moneda: Moneda;
  nota?: string;
  /** "suscripcion", "tarjeta", "sueldo_diario" y "feriado" vienen solas de otras secciones y no se editan desde acá. */
  origen: "manual" | "suscripcion" | "tarjeta" | "sueldo_diario" | "feriado";
  /** La previsión original (sólo si `origen` es "manual"), para editarla. */
  prevision?: Prevision;
  cumplida: boolean;
  repite: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");

export const fechaIso = (year: number, mes0: number, dia: number) =>
  `${year}-${pad(mes0 + 1)}-${pad(dia)}`;

export const diasEnMes = (year: number, mes0: number) =>
  new Date(year, mes0 + 1, 0).getDate();

const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

function partesFecha(fecha: string): { y: number; m0: number; d: number } | null {
  const r = RE_FECHA.exec(fecha);
  if (!r) return null;
  const y = Number(r[1]);
  const m0 = Number(r[2]) - 1;
  const d = Number(r[3]);
  if (m0 < 0 || m0 > 11 || d < 1 || d > 31) return null;
  return { y, m0, d };
}

/** Negativo si `a` es un mes anterior a `b`, 0 si es el mismo, positivo si es posterior. */
export const compararMes = (a: MonthKey, b: MonthKey) =>
  a.year * 12 + a.month - (b.year * 12 + b.month);

const periodoDe = (key: MonthKey) => `${key.year}-${pad(key.month + 1)}`;

const sumarMeses = (key: MonthKey, delta: number): MonthKey => {
  const total = key.year * 12 + key.month + delta;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
};

const ORDEN_TIPO: Record<TipoPrevision, number> = {
  ingreso: 0,
  gasto: 1,
  ahorro: 2,
  nota: 3,
};

function ordenar(ocurrencias: Ocurrencia[]): Ocurrencia[] {
  return [...ocurrencias].sort(
    (a, b) =>
      a.fecha.localeCompare(b.fecha) ||
      ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] ||
      a.titulo.localeCompare(b.titulo),
  );
}

/**
 * Previsiones manuales que caen en el mes. Las que se repiten se expanden: la
 * mensual cae todos los meses desde su fecha (un 31 pasa al último día de los
 * meses más cortos) y la anual cada año, en el mismo mes y día (29/2 → 28/2).
 */
export function previsionesEnMes(
  previsiones: Prevision[],
  key: MonthKey,
): Ocurrencia[] {
  const out: Ocurrencia[] = [];
  for (const p of previsiones) {
    if (p.eliminado) continue;
    const f = partesFecha(p.fecha);
    if (!f) continue;

    let dia: number | null = null;
    if (p.repetir === "mensual") {
      if (compararMes(key, { year: f.y, month: f.m0 }) >= 0) {
        dia = Math.min(f.d, diasEnMes(key.year, key.month));
      }
    } else if (p.repetir === "anual") {
      if (key.month === f.m0 && key.year >= f.y) {
        dia = Math.min(f.d, diasEnMes(key.year, key.month));
      }
    } else if (key.year === f.y && key.month === f.m0) {
      dia = f.d;
    }
    if (dia == null) continue;

    const fecha = fechaIso(key.year, key.month, dia);
    out.push({
      clave: `p${p.id}-${fecha}`,
      fecha,
      tipo: p.tipo,
      titulo: p.titulo,
      monto: p.tipo === "nota" ? 0 : p.monto,
      moneda: p.moneda,
      nota: p.nota,
      origen: "manual",
      prevision: p,
      // Una previsión que se repite se cumple mes a mes (`cumplidas_meses`).
      cumplida:
        p.repetir === "ninguna" ? !!p.cumplida : !!p.cumplidas_meses?.includes(periodoDe(key)),
      repite: p.repetir !== "ninguna",
    });
  }
  return ordenar(out);
}

/**
 * Cobros automáticos de las suscripciones activas, como gastos previstos.
 * Sólo del mes actual en adelante: en los meses pasados el cobro ya es un
 * movimiento real y la suscripción de hoy podría no haber existido entonces.
 */
export function suscripcionesEnMes(
  suscripciones: Suscripcion[],
  key: MonthKey,
  hoy: Date = new Date(),
): Ocurrencia[] {
  if (compararMes(key, monthKey(hoy)) < 0) return [];

  const periodo = periodoDe(key);
  const out: Ocurrencia[] = [];
  for (const s of suscripciones) {
    if (s.eliminado || !s.activa) continue;
    const fecha = fechaIso(
      key.year,
      key.month,
      Math.min(Math.max(1, s.dia_cobro), diasEnMes(key.year, key.month)),
    );
    out.push({
      clave: `s${s.id}-${fecha}`,
      fecha,
      tipo: "gasto",
      titulo: s.descripcion,
      monto: s.monto,
      moneda: s.moneda,
      origen: "suscripcion",
      cumplida: !!s.ultimo_cobro_periodo && s.ultimo_cobro_periodo >= periodo,
      repite: true,
    });
  }
  return ordenar(out);
}

/**
 * Pago de las tarjetas del período "yyyy-MM": un solo gasto por moneda, que junta
 * los resúmenes de todas las tarjetas y le resta las suscripciones que se
 * descuentan de la tarjeta (esas se cobran aparte, en su propia fecha, así que
 * no se cuentan dos veces). Cae en el vencimiento más cercano de las tarjetas
 * del período (un 31 pasa al último día del mes). Si ya se pagó todo queda
 * como cumplido; si no, vale lo que falta pagar.
 */
export function tarjetasEnMes(
  tarjetas: Tarjeta[],
  deudas: DeudaTarjeta[],
  key: MonthKey,
  suscripciones: Suscripcion[] = [],
): Ocurrencia[] {
  const periodo = periodoDe(key);
  const descuento = descuentoMensualPorMoneda(suscripcionesDescontables(suscripciones));
  const porMoneda = new Map<Moneda, { total: number; pendiente: number; dia: number }>();
  for (const t of tarjetas) {
    if (t.id == null) continue;
    const deuda = deudas.find((d) => d.tarjeta_id === t.id && d.periodo === periodo);
    if (!deuda || !(deuda.monto_total > 0)) continue;
    const dia = Math.min(Math.max(1, t.dia_vencimiento), diasEnMes(key.year, key.month));
    const acc = porMoneda.get(t.moneda) ?? { total: 0, pendiente: 0, dia };
    acc.total += deuda.monto_total;
    acc.pendiente += Math.max(0, deuda.monto_total - deuda.monto_pagado);
    acc.dia = Math.min(acc.dia, dia);
    porMoneda.set(t.moneda, acc);
  }

  const out: Ocurrencia[] = [];
  for (const [moneda, acc] of porMoneda) {
    const rest = descuento[moneda] ?? 0;
    const cumplida = acc.pendiente < 0.005;
    const monto = Math.round(((cumplida ? acc.total : acc.pendiente) - rest) * 100) / 100;
    if (monto <= 0) continue; // las suscripciones cubren todo el resumen: no hay nada que transferir
    const fecha = fechaIso(key.year, key.month, acc.dia);
    out.push({
      clave: `t-${moneda}-${fecha}`,
      fecha,
      tipo: "gasto",
      titulo: "Pago de tarjetas",
      monto,
      moneda,
      origen: "tarjeta",
      cumplida,
      repite: false,
    });
  }
  return ordenar(out);
}

/**
 * Título con el que el calendario marca un cobro de sueldo previsto. Es una
 * previsión de ingreso común (sin campo extra), así que se edita, sincroniza y
 * entra en la proyección de saldo como cualquier otra.
 */
export const TITULO_SUELDO = "Sueldo";

/** ¿Esta ocurrencia es un cobro de sueldo marcado a mano? */
export const esOcurrenciaSueldo = (o: Ocurrencia) =>
  o.origen === "manual" && o.tipo === "ingreso" && o.titulo === TITULO_SUELDO;

/** Sueldos del mes por fecha (si hubiera más de uno el mismo día, queda el primero). */
export function sueldosPorDia(ocurrencias: Ocurrencia[]): Map<string, Ocurrencia> {
  const mapa = new Map<string, Ocurrencia>();
  for (const o of ocurrencias) {
    if (esOcurrenciaSueldo(o) && !mapa.has(o.fecha)) mapa.set(o.fecha, o);
  }
  return mapa;
}

export interface ResumenSueldos {
  cantidad: number;
  /** Suma de todos los sueldos marcados, cobrados o no. */
  total: number;
  /** Lo que todavía no se marcó como cumplido. */
  pendiente: number;
}

/** Cantidad y montos de los sueldos marcados, por moneda. */
export function resumenSueldos(
  ocurrencias: Ocurrencia[],
): Partial<Record<Moneda, ResumenSueldos>> {
  const out: Partial<Record<Moneda, ResumenSueldos>> = {};
  for (const o of ocurrencias) {
    if (!esOcurrenciaSueldo(o)) continue;
    const r = (out[o.moneda] ??= { cantidad: 0, total: 0, pendiente: 0 });
    r.cantidad += 1;
    r.total += o.monto;
    if (!o.cumplida) r.pendiente += o.monto;
  }
  return out;
}

/**
 * ¿Un sueldo automático puede caer en este día? Sí en cualquier día del mes
 * actual (también los que ya pasaron, para ver el mes completo) y de los meses
 * siguientes; no en meses pasados. Los domingos no si están apagados. No mira
 * los días libres: sirve para decidir si ofrecer el interruptor de ese día.
 */
export function diaConSueldoAutomatico(
  fecha: string,
  domingos: boolean,
  hoy: Date = new Date(),
): boolean {
  const f = partesFecha(fecha);
  if (!f) return false;
  if (!domingos && new Date(f.y, f.m0, f.d).getDay() === 0) return false;
  return fecha >= fechaIso(hoy.getFullYear(), hoy.getMonth(), 1);
}

/** ¿Ese día corresponde sueldo según la configuración (domingos, días libres, feriados)? No mira si el mes ya pasó. */
function diaCobraSueldo(config: ConfigSueldoDiario, fecha: string): boolean {
  const f = partesFecha(fecha);
  if (!f) return false;
  if (!config.domingos && new Date(f.y, f.m0, f.d).getDay() === 0) return false;
  if (config.diasLibres.includes(fecha)) return false;
  if (config.feriados.includes(fecha) && !config.feriadosTrabajados.includes(fecha)) return false;
  return true;
}

/** Lo que corresponde cobrar ese día: lo marcado en la Cuenta sueldo, o el día entero si es de trabajo. */
function montoDelDia(config: ConfigSueldoDiario, fecha: string): number {
  const marcado = config.diasMarcados?.[fecha];
  if (marcado !== undefined) return marcado;
  return diaCobraSueldo(config, fecha) ? config.monto : 0;
}

const fechaDe = (d: Date) => fechaIso(d.getFullYear(), d.getMonth(), d.getDate());
const hoyIso = fechaDe;

/**
 * Lo que arrastra el sueldo hasta ayer (sin contar hoy): lo que correspondía
 * cobrar en los días de trabajo desde `arrastreDesde` menos lo que se cobró.
 * Positivo = te quedaron debiendo (se suma a hoy); negativo = cobraste de más
 * (se descuenta de hoy). 0 si el arrastre está apagado o todavía no empezó.
 * `cobrados` es lo cobrado de sueldo cada día, de TODO el período.
 */
export function arrastreSueldo(
  config: ConfigSueldoDiario,
  hoy: Date,
  cobrados: Readonly<Record<string, number>>,
): number {
  const desde = config.arrastreDesde ?? "";
  const hasta = hoyIso(hoy);
  const inicio = partesFecha(desde);
  if (!inicio || !(config.monto > 0) || desde > hasta) return 0;
  // Arranca hoy: todavía no se devengó ningún día, pero el saldo que se fijó (ajuste) ya vale.
  if (desde === hasta) return Math.round((config.ajuste ?? 0) * 100) / 100;
  let devengado = 0;
  for (let i = 0; i < 3650; i++) {
    const f = fechaDe(new Date(inicio.y, inicio.m0, inicio.d + i));
    if (f >= hasta) break;
    devengado += montoDelDia(config, f);
  }
  let cobrado = 0;
  for (const [f, m] of Object.entries(cobrados)) if (f >= desde && f < hasta) cobrado += m;
  return Math.round((devengado - cobrado + (config.ajuste ?? 0)) * 100) / 100;
}

/**
 * Saldo del sueldo contando HOY: lo que correspondía cobrar desde que empezó el
 * arrastre hasta hoy inclusive, menos lo cobrado. Positivo = te deben (a tu
 * favor); negativo = cobraste de más (en tu contra). 0 si el arrastre está apagado.
 */
export function saldoSueldo(
  config: ConfigSueldoDiario,
  hoy: Date,
  cobrados: Readonly<Record<string, number>>,
): number {
  return arrastreSueldo(config, new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1), cobrados);
}

/**
 * Arrastre con el que entra cada día desde hoy hasta `hasta` (inclusive). Lo
 * que se debe de ayer se suma a hoy; lo cobrado de más se va descontando de los
 * días siguientes. Se supone que lo que falta se cobra el mismo día.
 */
function arrastresDesdeHoy(
  config: ConfigSueldoDiario,
  hasta: string,
  hoy: Date,
  cobrados: Readonly<Record<string, number>>,
): Map<string, number> {
  const out = new Map<string, number>();
  const h = hoyIso(hoy);
  let c = arrastreSueldo(config, hoy, cobrados);
  for (let i = 0; i < 800; i++) {
    const f = fechaDe(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + i));
    if (f > hasta) break;
    out.set(f, c);
    const base = montoDelDia(config, f);
    const resto = c + base - (f === h ? (cobrados[f] ?? 0) : 0);
    // En un día de trabajo lo que falta se cobra ese día; en uno sin trabajo (domingo
    // apagado, libre, feriado) la deuda sigue esperando al próximo.
    c = base > 0 ? Math.min(0, resto) : resto;
  }
  return out;
}

/**
 * Cobro previsto de cada día del mes, para ver el mes entero (totales, ahorros).
 * Los días anteriores a hoy vienen `cumplidos`: ya son reales y están en las
 * cuentas, así que suman a los totales del mes pero no al saldo estimado. Se
 * saltean los domingos si están apagados, los días libres y los feriados (salvo
 * los marcados como trabajados). Sin monto (0, negativo o NaN) no prevé nada.
 */
export function sueldoDiarioEnMes(
  config: ConfigSueldoDiario,
  key: MonthKey,
  hoy: Date = new Date(),
  cobrados: Readonly<Record<string, number>> = {},
): Ocurrencia[] {
  if (!(config.monto > 0)) return [];
  const libres = new Set(config.diasLibres);
  const feriados = new Set(config.feriados);
  const trabajados = new Set(config.feriadosTrabajados);
  const desdeHoy = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const arrastre =
    config.arrastreDesde && config.arrastreDesde <= desdeHoy
      ? arrastresDesdeHoy(config, fechaIso(key.year, key.month, diasEnMes(key.year, key.month)), hoy, cobrados)
      : null;
  const out: Ocurrencia[] = [];
  for (let dia = 1; dia <= diasEnMes(key.year, key.month); dia++) {
    const fecha = fechaIso(key.year, key.month, dia);
    const marcado = config.diasMarcados?.[fecha];
    // Un día marcado en la Cuenta sueldo cuenta aunque sea libre, domingo o feriado (en meses que no pasaron).
    const trabaja =
      marcado !== undefined
        ? fecha >= fechaIso(hoy.getFullYear(), hoy.getMonth(), 1)
        : diaConSueldoAutomatico(fecha, config.domingos, hoy) &&
          !libres.has(fecha) &&
          !(feriados.has(fecha) && !trabajados.has(fecha));
    const base = marcado ?? config.monto;
    if (arrastre && fecha >= desdeHoy) {
      // Con arrastre: lo de hoy = el día + lo que se debe (o menos lo cobrado de más) − lo cobrado hoy.
      // Sin trabajo ese día no hay ingreso previsto, aunque queden deudas de antes.
      if (!trabaja || base <= 0) continue;
      const debe = Math.max(
        0,
        base + (arrastre.get(fecha) ?? 0) - (fecha === desdeHoy ? (cobrados[fecha] ?? 0) : 0),
      );
      out.push({
        clave: `sd-${fecha}`,
        fecha,
        tipo: "ingreso",
        titulo: TITULO_SUELDO,
        monto: debe > 0 ? debe : base,
        moneda: "ARS",
        origen: "sueldo_diario",
        cumplida: debe <= 0,
        repite: true,
      });
      continue;
    }
    if (!trabaja) continue;
    // Lo cobrado ese día ya está en la cuenta: sólo queda previsto el resto (si no, nada).
    const cobrado = cobrados[fecha] ?? 0;
    const falta = base - cobrado;
    out.push({
      clave: `sd-${fecha}`,
      fecha,
      tipo: "ingreso",
      titulo: TITULO_SUELDO,
      monto: falta > 0 && cobrado > 0 ? falta : base,
      moneda: "ARS",
      origen: "sueldo_diario",
      cumplida: fecha < desdeHoy || falta <= 0,
      repite: true,
    });
  }
  return out;
}

/** Feriados del mes como notas sin plata; los que ya pasaron vienen cumplidos. */
export function feriadosEnMes(
  feriados: Record<string, Feriado>,
  key: MonthKey,
  hoy: Date = new Date(),
): Ocurrencia[] {
  const prefijo = periodoDe(key);
  const desdeHoy = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return Object.entries(feriados)
    .filter(([fecha]) => fecha.startsWith(`${prefijo}-`))
    .map(([fecha, f]) => ({
      clave: `f-${fecha}`,
      fecha,
      tipo: "nota" as const,
      titulo: f.nombre,
      monto: 0,
      moneda: "ARS" as const,
      nota: f.tipo === "feriado" ? "Feriado nacional" : "Día no laborable",
      origen: "feriado" as const,
      cumplida: fecha < desdeHoy,
      repite: false,
    }));
}

/**
 * Une previsiones, suscripciones, resúmenes de tarjeta, feriados y sueldo diario del mes
 * en una sola lista ordenada. Un sueldo marcado a mano en un día reemplaza al
 * automático de ese día.
 */
export function ocurrenciasDelMes(
  datos: DatosCalendario,
  key: MonthKey,
  hoy: Date = new Date(),
): Ocurrencia[] {
  const manuales = previsionesEnMes(datos.previsiones, key);
  const diasConSueldoManual = new Set(manuales.filter(esOcurrenciaSueldo).map((o) => o.fecha));
  const sueldoAutomatico = (
    datos.sueldoDiario
      ? sueldoDiarioEnMes(datos.sueldoDiario, key, hoy, datos.sueldoCobradoPorDia)
      : []
  ).filter((o) => !diasConSueldoManual.has(o.fecha));
  return ordenar([
    ...manuales,
    ...suscripcionesEnMes(datos.suscripciones, key, hoy),
    ...tarjetasEnMes(datos.tarjetas, datos.deudas, key, datos.suscripciones),
    ...feriadosEnMes(datos.feriados ?? {}, key, hoy),
    ...sueldoAutomatico,
  ]);
}

export function agruparPorDia(ocurrencias: Ocurrencia[]): Map<string, Ocurrencia[]> {
  const mapa = new Map<string, Ocurrencia[]>();
  for (const o of ocurrencias) {
    const lista = mapa.get(o.fecha);
    if (lista) lista.push(o);
    else mapa.set(o.fecha, [o]);
  }
  return mapa;
}

export interface TotalesPrevision {
  gastos: number;
  ahorros: number;
  ingresos: number;
  /** Lo que queda libre si todo se cumple: ingresos − gastos − ahorros. */
  libre: number;
}

/** Totales por moneda (sólo aparecen las monedas que tienen algo). Las notas no suman. */
export function totalesDelMes(
  ocurrencias: Ocurrencia[],
): Partial<Record<Moneda, TotalesPrevision>> {
  const out: Partial<Record<Moneda, TotalesPrevision>> = {};
  for (const o of ocurrencias) {
    if (o.tipo === "nota") continue;
    const t = (out[o.moneda] ??= { gastos: 0, ahorros: 0, ingresos: 0, libre: 0 });
    if (o.tipo === "gasto") t.gastos += o.monto;
    else if (o.tipo === "ahorro") t.ahorros += o.monto;
    else t.ingresos += o.monto;
    t.libre = t.ingresos - t.gastos - t.ahorros;
  }
  return out;
}

export interface ProyeccionSaldo {
  /** Suma de los saldos de las cuentas de esa moneda hoy. */
  saldoActual: number;
  /** Lo que falta por entrar / salir / apartar hasta el fin del mes elegido. */
  ingresos: number;
  gastos: number;
  ahorros: number;
  /** saldoActual + ingresos − gastos (el ahorro sigue en la cuenta). */
  saldoEstimado: number;
  /** saldoEstimado − ahorros: lo que queda para gastar si se aparta todo lo previsto. */
  disponible: number;
}

/**
 * Cuánto tendrías en las cuentas al terminar `hasta` si se cumple todo lo que
 * falta: suma, mes por mes desde el actual, lo previsto que todavía NO se
 * marcó como cumplido (lo vencido sin tildar sigue contando, porque no se
 * registró). Los meses anteriores al actual no tienen proyección.
 */
export function proyectarSaldo(
  datos: DatosCalendario,
  cuentas: Cuenta[],
  hasta: MonthKey,
  hoy: Date = new Date(),
): Partial<Record<Moneda, ProyeccionSaldo>> {
  const actual = monthKey(hoy);
  if (compararMes(hasta, actual) < 0) return {};

  const out: Partial<Record<Moneda, ProyeccionSaldo>> = {};
  for (const c of cuentas) {
    const p = (out[c.moneda] ??= {
      saldoActual: 0,
      ingresos: 0,
      gastos: 0,
      ahorros: 0,
      saldoEstimado: 0,
      disponible: 0,
    });
    p.saldoActual += c.saldo || 0;
  }

  for (let i = 0; compararMes(sumarMeses(actual, i), hasta) <= 0; i++) {
    for (const o of ocurrenciasDelMes(datos, sumarMeses(actual, i), hoy)) {
      if (o.cumplida || o.tipo === "nota") continue;
      const p = out[o.moneda];
      if (!p) continue; // una moneda sin cuentas no tiene saldo sobre el cual proyectar
      if (o.tipo === "ingreso") p.ingresos += o.monto;
      else if (o.tipo === "gasto") p.gastos += o.monto;
      else p.ahorros += o.monto;
    }
  }

  for (const p of Object.values(out)) {
    p.saldoEstimado = p.saldoActual + p.ingresos - p.gastos;
    p.disponible = p.saldoEstimado - p.ahorros;
  }
  return out;
}

/**
 * Saldo estimado de cada día del mes `key` (en pesos): lo que hay hoy en las
 * cuentas más todo lo previsto que todavía no se cumplió hasta ese día —
 * ingresos (sueldo incluido), gastos, suscripciones y resúmenes de tarjeta. El
 * ahorro no baja el saldo (sigue en la cuenta), igual que en `proyectarSaldo`,
 * y el último día del mes da lo mismo que su `saldoEstimado`. Lo vencido sin
 * tildar cuenta desde hoy. Sólo hay valor de hoy en adelante: los días
 * anteriores y los meses pasados quedan afuera; sin cuentas en pesos no hay
 * proyección.
 */
export function saldoPorDia(
  datos: DatosCalendario,
  cuentas: Cuenta[],
  key: MonthKey,
  hoy: Date = new Date(),
): Map<string, number> {
  const out = new Map<string, number>();
  const actual = monthKey(hoy);
  if (compararMes(key, actual) < 0) return out;

  const enPesos = cuentas.filter((c) => c.moneda === "ARS");
  if (enPesos.length === 0) return out;

  // Cada movimiento pendiente en pesos, con su efecto en el saldo, desde este mes hasta `key`.
  const movimientos: { fecha: string; delta: number }[] = [];
  for (let i = 0; compararMes(sumarMeses(actual, i), key) <= 0; i++) {
    for (const o of ocurrenciasDelMes(datos, sumarMeses(actual, i), hoy)) {
      if (o.cumplida || o.moneda !== "ARS") continue;
      if (o.tipo === "ingreso") movimientos.push({ fecha: o.fecha, delta: o.monto });
      else if (o.tipo === "gasto") movimientos.push({ fecha: o.fecha, delta: -o.monto });
    }
  }
  movimientos.sort((a, b) => a.fecha.localeCompare(b.fecha));

  const hoyIso = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  let saldo = enPesos.reduce((s, c) => s + (c.saldo || 0), 0);
  let i = 0;
  for (let dia = 1; dia <= diasEnMes(key.year, key.month); dia++) {
    const fecha = fechaIso(key.year, key.month, dia);
    while (i < movimientos.length && movimientos[i].fecha <= fecha) saldo += movimientos[i++].delta;
    if (fecha >= hoyIso) out.set(fecha, saldo);
  }
  return out;
}

/** Pesos cobrados de sueldo cada día (hora local), sumando todos los cobros registrados ese día. */
export function sueldoCobradoPorDia(transacciones: Transaccion[]): Record<string, number> {
  const dias: Record<string, number> = {};
  for (const t of transacciones) {
    if (t.eliminado || t.tipo !== "ingreso" || t.moneda !== "ARS" || t.categoria !== "Sueldo") continue;
    const d = new Date(t.fecha);
    if (Number.isNaN(d.getTime())) continue;
    const dia = fechaIso(d.getFullYear(), d.getMonth(), d.getDate());
    dias[dia] = (dias[dia] ?? 0) + Math.abs(t.monto);
  }
  return dias;
}

/** Cómo viene el sueldo de hoy: lo que prevé el calendario, lo que ya cobraste y lo que falta. */
export interface SueldoDeHoy {
  /** Lo que corresponde al día (sin arrastre ni lo ya cobrado). */
  previsto: number;
  cobrado: number;
  /** Diferencia de días anteriores: + te deben, − cobraste de más. 0 si el arrastre está apagado. */
  arrastre: number;
  /** Saldo del sueldo contando hoy (+ a tu favor, − en tu contra). 0 si el arrastre está apagado. */
  saldo: number;
  /** Lo que falta cobrar hoy: día + arrastre − cobrado (nunca negativo). */
  falta: number;
  /** Lo que vale un turno, para cobrar de a medio día (si está configurado). */
  montoTurno?: number;
  /** Turnos que corresponden hoy (2 = día completo, 1 = medio turno). Sólo con `montoTurno`. */
  turnos?: number;
  /** Turnos de hoy ya cobrados (lo cobrado hoy dividido por el valor del turno, sin pasar de `turnos`). */
  turnosCobrados?: number;
}

/**
 * Sueldo de hoy para el botón "Cobrar sueldo" del dashboard: lo previsto es
 * el sueldo que el calendario pone en el día (automático o marcado a mano) y
 * lo cobrado, los cobros de sueldo registrados hoy.
 */
export function sueldoDeHoy(
  datos: DatosCalendario,
  transacciones: Transaccion[],
  hoy: Date = new Date(),
): SueldoDeHoy {
  const fecha = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  // Sin descontar lo cobrado ni arrastrar: acá se quiere el sueldo entero del día.
  const cfg = datos.sueldoDiario;
  const sinCobros: DatosCalendario = {
    ...datos,
    sueldoCobradoPorDia: undefined,
    sueldoDiario: cfg && { ...cfg, arrastreDesde: undefined },
  };
  const previsto = ocurrenciasDelMes(sinCobros, monthKey(hoy), hoy)
    .filter((o) => o.fecha === fecha && (o.origen === "sueldo_diario" || esOcurrenciaSueldo(o)))
    .reduce((s, o) => s + o.monto, 0);
  const cobrados = sueldoCobradoPorDia(transacciones);
  const cobrado = cobrados[fecha] ?? 0;
  const arrastre = cfg?.arrastreDesde ? arrastreSueldo(cfg, hoy, cobrados) : 0;
  // En un día sin sueldo no se cobra: el saldo a favor espera al próximo día de trabajo.
  const falta = previsto > 0 ? Math.max(0, Math.round((previsto + arrastre - cobrado) * 100) / 100) : 0;
  return {
    previsto,
    cobrado,
    arrastre,
    saldo: cfg?.arrastreDesde ? saldoSueldo(cfg, hoy, cobrados) : 0,
    falta,
    ...(cfg?.montoTurno
      ? {
          montoTurno: cfg.montoTurno,
          turnos: Math.round(previsto / cfg.montoTurno),
          // Turnos ya saldados: lo del día que ya no falta (cobrado hoy o adelantado de otros días).
          turnosCobrados: Math.min(
            Math.round(previsto / cfg.montoTurno),
            Math.floor(Math.max(0, previsto - falta) / cfg.montoTurno),
          ),
        }
      : {}),
  };
}

/** Cuántos días de diferencia puede haber entre un movimiento y su previsión para darlos por el mismo. */
export const VENTANA_CONCILIACION_DIAS = 10;

const diasEntre = (a: string, b: string): number => {
  const t = (f: string) => {
    const [y, m, d] = f.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.abs(Math.round((t(a) - t(b)) / 86400000));
};

/**
 * La ocurrencia de una previsión manual (todavía sin cumplir) que corresponde a
 * un movimiento recién registrado: mismo tipo (gasto↔egreso, ingreso↔ingreso),
 * misma moneda, el MISMO monto y una fecha a no más de
 * `VENTANA_CONCILIACION_DIAS` días. Si hay varias, la más cercana en fecha.
 * Las que se repiten también se concilian: se cumple la ocurrencia de ese mes.
 */
export function ocurrenciaParaConciliar(
  previsiones: Prevision[],
  mov: { tipo: "gasto" | "ingreso"; moneda: Moneda; monto: number; fecha: string },
): Ocurrencia | undefined {
  const partes = partesFecha(mov.fecha);
  if (!partes) return undefined;
  const centro: MonthKey = { year: partes.y, month: partes.m0 };

  let mejor: { o: Ocurrencia; dist: number } | undefined;
  for (const delta of [-1, 0, 1]) {
    for (const o of previsionesEnMes(previsiones, sumarMeses(centro, delta))) {
      if (o.cumplida || o.tipo !== mov.tipo || o.moneda !== mov.moneda) continue;
      if (Math.abs(o.monto - mov.monto) >= 0.005) continue;
      const dist = diasEntre(o.fecha, mov.fecha);
      if (dist > VENTANA_CONCILIACION_DIAS) continue;
      const id = o.prevision?.id ?? 0;
      if (!mejor || dist < mejor.dist || (dist === mejor.dist && id < (mejor.o.prevision?.id ?? 0))) {
        mejor = { o, dist };
      }
    }
  }
  return mejor?.o;
}

/** Saldo de un día del calendario: `real` si el día ya cerró, estimado si es hoy o futuro. */
export interface SaldoDia {
  saldo: number;
  real: boolean;
}

/** Efecto de un movimiento sobre el saldo de su cuenta (el mismo signo que usa `actions.ts`). */
const efectoEnSaldo = (t: Transaccion): number =>
  t.tipo === "ingreso" || t.tipo === "devolucion" ? Math.abs(t.monto) : -Math.abs(t.monto);

/**
 * Saldo REAL en pesos al cierre de cada día ya terminado del mes `key` (los
 * anteriores a hoy), reconstruido hacia atrás: lo que hay hoy en las cuentas
 * menos lo que se movió DESPUÉS de ese día. Así cada gasto o ingreso
 * registrado (un ingreso extra por fuera del sueldo incluido) queda reflejado
 * en el día en que ocurrió. Los movimientos borrados y los de otras monedas
 * no cuentan; el día se toma en hora local. Sin cuentas en pesos no hay saldo.
 */
export function saldoRealPorDia(
  cuentas: Cuenta[],
  transacciones: Transaccion[],
  key: MonthKey,
  hoy: Date = new Date(),
): Map<string, number> {
  const out = new Map<string, number>();
  const enPesos = cuentas.filter((c) => c.moneda === "ARS" && c.id != null);
  if (enPesos.length === 0) return out;
  const ids = new Set(enPesos.map((c) => c.id));

  const hoyIso = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const movimientos: { fecha: string; delta: number }[] = [];
  for (const t of transacciones) {
    if (t.eliminado || t.moneda !== "ARS" || !ids.has(t.cuenta_id)) continue;
    const d = new Date(t.fecha);
    if (Number.isNaN(d.getTime())) continue;
    movimientos.push({ fecha: fechaIso(d.getFullYear(), d.getMonth(), d.getDate()), delta: efectoEnSaldo(t) });
  }

  const dias = diasEnMes(key.year, key.month);
  const fechas: string[] = [];
  for (let dia = 1; dia <= dias; dia++) {
    const fecha = fechaIso(key.year, key.month, dia);
    if (fecha < hoyIso) fechas.push(fecha);
  }
  const actual = enPesos.reduce((s, c) => s + (c.saldo || 0), 0);
  for (const fecha of fechas) {
    const despues = movimientos.reduce((s, m) => (m.fecha > fecha ? s + m.delta : s), 0);
    out.set(fecha, actual - despues);
  }
  return out;
}

/**
 * Saldo de cada día del mes para mostrar en el calendario: real para los días
 * que ya cerraron (con los movimientos que cargaste) y estimado desde hoy
 * (lo que hay en las cuentas más lo previsto que falta).
 */
export function saldosDelCalendario(
  datos: DatosCalendario,
  cuentas: Cuenta[],
  transacciones: Transaccion[],
  key: MonthKey,
  hoy: Date = new Date(),
): Map<string, SaldoDia> {
  const out = new Map<string, SaldoDia>();
  for (const [fecha, saldo] of saldoRealPorDia(cuentas, transacciones, key, hoy)) {
    out.set(fecha, { saldo, real: true });
  }
  for (const [fecha, saldo] of saldoPorDia(datos, cuentas, key, hoy)) {
    out.set(fecha, { saldo, real: false });
  }
  return out;
}

export interface RealDelMes {
  gastos: number;
  ingresos: number;
}

/**
 * Lo que realmente pasó en el mes (movimientos cargados), para compararlo con
 * lo previsto. Los cambios de divisa no cuentan: son plata que cambia de
 * moneda, no un gasto ni un ingreso. El mes se toma en hora local.
 */
export function realDelMes(
  transacciones: Transaccion[],
  key: MonthKey,
): Partial<Record<Moneda, RealDelMes>> {
  const out: Partial<Record<Moneda, RealDelMes>> = {};
  for (const t of transacciones) {
    if (t.eliminado || t.categoria === CATEGORIA_CAMBIO_DIVISA) continue;
    if (t.tipo !== "egreso" && t.tipo !== "ingreso") continue;
    const d = new Date(t.fecha);
    if (Number.isNaN(d.getTime())) continue;
    if (d.getFullYear() !== key.year || d.getMonth() !== key.month) continue;
    const r = (out[t.moneda] ??= { gastos: 0, ingresos: 0 });
    if (t.tipo === "egreso") r.gastos += t.monto;
    else r.ingresos += t.monto;
  }
  return out;
}

/**
 * Lo previsto que todavía no se cumplió y cae en los próximos `dias` días (hoy
 * incluido). El sueldo diario automático no se lista: serían un renglón por día
 * y taparía lo que de verdad hay que mirar.
 */
export function proximasOcurrencias(
  datos: DatosCalendario,
  dias: number,
  hoy: Date = new Date(),
): Ocurrencia[] {
  const desde = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const fin = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + dias);
  const hasta = fechaIso(fin.getFullYear(), fin.getMonth(), fin.getDate());

  const out: Ocurrencia[] = [];
  const primero = monthKey(hoy);
  const ultimo = monthKey(fin);
  for (let i = 0; compararMes(sumarMeses(primero, i), ultimo) <= 0; i++) {
    for (const o of ocurrenciasDelMes(datos, sumarMeses(primero, i), hoy)) {
      if (o.origen === "sueldo_diario") continue;
      if (!o.cumplida && o.fecha >= desde && o.fecha <= hasta) out.push(o);
    }
  }
  return ordenar(out);
}
