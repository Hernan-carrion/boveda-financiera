import { startOfMonth, endOfMonth, isWithinInterval } from "date-fns";
import type { Presupuesto, Transaccion, Moneda } from "./db";
import { periodoActual } from "./utils";

/**
 * Cálculo puro del avance de presupuestos mensuales por categoría.
 * No toca IndexedDB ni la red.
 */

/** Cómo va el gasto del mes respecto del tiempo transcurrido (sólo el mes en curso). */
export interface RitmoPresupuesto {
  /** Lo que se gastaría en todo el mes si sigue este ritmo. */
  proyectado: number;
  /** Día del mes en que se pasaría del límite a este ritmo (null si no se pasa o ya se pasó). */
  diaEnQueSePasa: number | null;
  /** Va a terminar el mes por encima del límite. */
  sePasa: boolean;
}

export interface AvancePresupuesto {
  presupuesto: Presupuesto;
  /** Sólo en el mes en curso y con algo gastado. */
  ritmo?: RitmoPresupuesto;
  gastado: number;
  restante: number;
  /** 0-100+ (puede superar 100 si se pasó del límite). */
  pct: number;
  estado: "ok" | "alerta" | "excedido";
}

/** Color/estado según el % consumido: >100 rojo, >80 naranja, resto ok. */
export function estadoPorPct(pct: number): AvancePresupuesto["estado"] {
  if (pct > 100) return "excedido";
  if (pct > 80) return "alerta";
  return "ok";
}

function esEgresoComputable(t: Transaccion): boolean {
  // Los gastos reintegrables no cuentan como egreso neto.
  return t.tipo === "egreso" && !t.reintegrable;
}

function enMes(fechaISO: string, ref: Date): boolean {
  const d = new Date(fechaISO);
  if (Number.isNaN(d.getTime())) return false;
  return isWithinInterval(d, { start: startOfMonth(ref), end: endOfMonth(ref) });
}

/**
 * Cruza los presupuestos del mes `mes` ("yyyy-MM") con las transacciones para
 * devolver el avance de cada uno, ordenado por % consumido descendente.
 */
/**
 * Ritmo de un presupuesto: proyecta el gasto de todo el mes con lo gastado
 * hasta hoy (lineal) y calcula en qué día se llegaría al límite.
 */
export function ritmoDePresupuesto(
  gastado: number,
  limite: number,
  hoy: Date = new Date(),
): RitmoPresupuesto | undefined {
  if (!(gastado > 0) || !(limite > 0)) return undefined;
  const diasMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
  const transcurridos = Math.max(1, hoy.getDate());
  const porDia = gastado / transcurridos;
  const proyectado = porDia * diasMes;
  const sePasa = proyectado > limite;
  const dia = Math.ceil(limite / porDia);
  return {
    proyectado,
    sePasa,
    // Si ya se pasó (gastado > limite) el día ya pasó: no hay nada que avisar.
    diaEnQueSePasa: sePasa && gastado <= limite && dia <= diasMes ? Math.max(dia, transcurridos) : null,
  };
}

export function calcularAvances(
  presupuestos: Presupuesto[],
  transacciones: Transaccion[],
  mes: string = periodoActual(),
  hoy: Date = new Date(),
): AvancePresupuesto[] {
  const [y, m] = mes.split("-").map(Number);
  const ref = new Date(y, (m || 1) - 1, 15);

  return presupuestos
    .filter((p) => !p.eliminado && p.mes === mes)
    .map((p) => {
      const gastado = transacciones
        .filter(
          (t) =>
            esEgresoComputable(t) &&
            t.moneda === p.moneda &&
            (t.categoria || "Sin categoría") === p.categoria &&
            enMes(t.fecha, ref),
        )
        .reduce((s, t) => s + Math.abs(t.monto || 0), 0);

      const limite = p.monto_limite > 0 ? p.monto_limite : 0;
      const pct = limite > 0 ? (gastado / limite) * 100 : gastado > 0 ? 100 : 0;

      return {
        presupuesto: p,
        gastado,
        restante: limite - gastado,
        pct,
        estado: estadoPorPct(pct),
        ...(mes === periodoActual(hoy) ? { ritmo: ritmoDePresupuesto(gastado, limite, hoy) } : {}),
      };
    })
    .sort((a, b) => b.pct - a.pct);
}

export function totalPresupuestado(
  presupuestos: Presupuesto[],
  mes: string,
  moneda: Moneda,
): number {
  return presupuestos
    .filter((p) => !p.eliminado && p.mes === mes && p.moneda === moneda)
    .reduce((s, p) => s + (p.monto_limite || 0), 0);
}
