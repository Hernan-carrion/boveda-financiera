import { format, addMonths, addDays, differenceInCalendarDays, parseISO } from "date-fns";
import { monthKey, type MonthKey } from "./historical";
import type { HabitoRegistro } from "./db";

/**
 * Cálculo puro para el módulo de hábitos: grilla del mes y racha actual a
 * partir de lo marcado. No toca IndexedDB ni la red.
 */

function diasDelMesNumero(key: MonthKey): number {
  return new Date(key.year, key.month + 1, 0).getDate();
}

export function mesVecino(key: MonthKey, delta: number): MonthKey {
  return monthKey(addMonths(new Date(key.year, key.month, 1), delta));
}

export interface DiaCalendarioHabito {
  numero: number;
  fecha: string; // "yyyy-MM-dd"
  diaSemana: number; // 0 (domingo) - 6 (sábado)
}

/** Todos los días del mes — a diferencia de la cuenta sueldo, acá se puede marcar cualquier día (incluido domingo). */
export function diasDelMes(key: MonthKey): DiaCalendarioHabito[] {
  const total = diasDelMesNumero(key);
  const out: DiaCalendarioHabito[] = [];
  for (let d = 1; d <= total; d++) {
    const fecha = new Date(key.year, key.month, d);
    out.push({ numero: d, fecha: format(fecha, "yyyy-MM-dd"), diaSemana: fecha.getDay() });
  }
  return out;
}

/** Mapa fecha -> registro, para buscar O(1) al pintar la grilla. */
export function mapaPorFecha(registros: HabitoRegistro[]): Map<string, HabitoRegistro> {
  return new Map(registros.map((r) => [r.fecha, r]));
}

/**
 * Racha actual: días consecutivos marcados contando hacia atrás desde hoy.
 * Si hoy todavía no se marcó, arranca a contar desde ayer — así la racha no
 * se "rompe" sólo por no haber abierto la app todavía en el día.
 */
export function calcularRacha(
  fechasMarcadas: Set<string>,
  hoy: Date = new Date(),
): number {
  let cursor = hoy;
  if (!fechasMarcadas.has(format(cursor, "yyyy-MM-dd"))) {
    cursor = addDays(cursor, -1);
  }
  let racha = 0;
  while (fechasMarcadas.has(format(cursor, "yyyy-MM-dd"))) {
    racha++;
    cursor = addDays(cursor, -1);
  }
  return racha;
}

/* ============================================================================
 *  Estado de cada celda del tracker mensual
 * ========================================================================== */

/** Hora local (23:58) a partir de la cual un día sin marcar se da por incompleto. */
export const CIERRE_HORA = 23;
export const CIERRE_MINUTO = 58;

/**
 * - `completa`: marcada como hecha.
 * - `incompleta`: no se marcó y el día ya cerró (pasó, o son las 23:58 o más).
 * - `pendiente`: hoy, todavía a tiempo de marcarla.
 * - `futura`: todavía no llegó el día; no se puede marcar.
 * - `previa`: el día es anterior a que existiera el hábito; no cuenta como falta.
 */
export type EstadoCelda = "completa" | "incompleta" | "pendiente" | "futura" | "previa";

/** "yyyy-MM-dd" en hora local. */
export function fechaISOLocal(d: Date = new Date()): string {
  return format(d, "yyyy-MM-dd");
}

/** ¿Ya son las 23:58 o más? A partir de ahí el día de hoy sin marcar queda en rojo. */
export function diaCerrado(ahora: Date = new Date()): boolean {
  return ahora.getHours() * 60 + ahora.getMinutes() >= CIERRE_HORA * 60 + CIERRE_MINUTO;
}

/**
 * Milisegundos hasta el próximo momento en que puede cambiar el estado de una
 * celda: las 23:58 de hoy (si todavía no pasaron) o la medianoche. Sirve para
 * programar un único temporizador en vez de consultar la hora cada segundo.
 */
export function msHastaProximoCambio(ahora: Date = new Date()): number {
  const corte = new Date(ahora);
  corte.setHours(CIERRE_HORA, CIERRE_MINUTO, 0, 0);
  const medianoche = new Date(ahora);
  medianoche.setHours(24, 0, 0, 0);
  const objetivo = ahora.getTime() < corte.getTime() ? corte : medianoche;
  return Math.max(objetivo.getTime() - ahora.getTime(), 1000);
}

/**
 * Primer día en el que el hábito "cuenta". No hay un campo de fecha de
 * creación (agregarlo exigiría una columna nueva en Supabase), así que se usa
 * lo más antiguo entre: el día en que se creó (un hábito sólo se escribe al
 * crearlo y al borrarlo, así que su `last_updated` es el de creación) y el
 * primer día que se marcó como hecho. Sin esto, un hábito nuevo aparecería con
 * todo el mes anterior en rojo.
 */
export function inicioHabito(
  habito: { last_updated?: string },
  fechasHechas: Iterable<string>,
  hoy: string,
): string {
  let inicio = hoy;
  if (habito.last_updated) {
    const creado = new Date(habito.last_updated);
    if (!Number.isNaN(creado.getTime())) {
      const fecha = fechaISOLocal(creado);
      if (fecha < inicio) inicio = fecha;
    }
  }
  for (const f of fechasHechas) if (f < inicio) inicio = f;
  return inicio;
}

export function estadoCelda(p: {
  fecha: string;
  hecho: boolean;
  /** Ver `inicioHabito`. */
  inicio: string;
  /** "yyyy-MM-dd" de hoy. */
  hoy: string;
  /** Resultado de `diaCerrado`. */
  cerrado: boolean;
}): EstadoCelda {
  if (p.hecho) return "completa";
  if (p.fecha > p.hoy) return "futura";
  if (p.fecha < p.inicio) return "previa";
  if (p.fecha < p.hoy) return "incompleta";
  return p.cerrado ? "incompleta" : "pendiente";
}

export function contarEstados(estados: EstadoCelda[]): { completas: number; incompletas: number } {
  let completas = 0;
  let incompletas = 0;
  for (const e of estados) {
    if (e === "completa") completas++;
    else if (e === "incompleta") incompletas++;
  }
  return { completas, incompletas };
}

/** Mejor racha histórica (la corrida consecutiva más larga en todo lo marcado). */
export function calcularMejorRacha(fechasMarcadas: string[]): number {
  if (fechasMarcadas.length === 0) return 0;
  const ordenadas = [...new Set(fechasMarcadas)].sort();
  let mejor = 1;
  let actual = 1;
  for (let i = 1; i < ordenadas.length; i++) {
    const dif = differenceInCalendarDays(parseISO(ordenadas[i]), parseISO(ordenadas[i - 1]));
    actual = dif === 1 ? actual + 1 : 1;
    mejor = Math.max(mejor, actual);
  }
  return mejor;
}
