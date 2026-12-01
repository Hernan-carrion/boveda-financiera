import { monthKey, type MonthKey } from "./historical";
import type {
  DeudaTarjeta,
  Moneda,
  Prevision,
  Suscripcion,
  Tarjeta,
  TipoPrevision,
} from "./db";

/**
 * Cálculo puro del calendario de previsiones: expande las previsiones (con sus
 * repeticiones) y las suscripciones activas a las fechas de un mes, las agrupa
 * por día y suma los totales. No toca IndexedDB ni la red.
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

export interface Ocurrencia {
  /** Único dentro del mes: sirve de `key` en listas. */
  clave: string;
  fecha: string; // "yyyy-MM-dd"
  tipo: TipoPrevision;
  titulo: string;
  monto: number;
  moneda: Moneda;
  nota?: string;
  /** "suscripcion" = viene sola de Suscripciones, no se edita desde acá. */
  origen: "manual" | "suscripcion";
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
      // Una previsión que se repite no tiene "cumplida" por ocurrencia.
      cumplida: p.repetir === "ninguna" && !!p.cumplida,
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

/** Une previsiones y suscripciones del mes en una sola lista ordenada. */
export function ocurrenciasDelMes(
  previsiones: Prevision[],
  suscripciones: Suscripcion[],
  key: MonthKey,
  hoy: Date = new Date(),
): Ocurrencia[] {
  return ordenar([
    ...previsionesEnMes(previsiones, key),
    ...suscripcionesEnMes(suscripciones, key, hoy),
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

/**
 * Lo que ya está comprometido en cuotas de tarjeta para un período
 * ("yyyy-MM"), por moneda. Es el mismo cálculo que "Próximo mes a pagar" de
 * Tarjetas: no se asigna a un día porque no depende de una fecha de cobro.
 */
export function cuotasTarjetasDelPeriodo(
  deudas: DeudaTarjeta[],
  tarjetas: Tarjeta[],
  periodo: string,
): Partial<Record<Moneda, number>> {
  const out: Partial<Record<Moneda, number>> = {};
  for (const t of tarjetas) {
    if (t.id == null) continue;
    const deuda = deudas.find((d) => d.tarjeta_id === t.id && d.periodo === periodo);
    const pendiente = deuda ? Math.max(0, deuda.monto_total - deuda.monto_pagado) : 0;
    if (pendiente > 0) out[t.moneda] = (out[t.moneda] ?? 0) + pendiente;
  }
  return out;
}
