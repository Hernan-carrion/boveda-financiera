import { differenceInCalendarDays, parseISO } from "date-fns";
import type { RepeticionRecordatorio } from "./db";

/**
 * Funciones puras para el módulo de recordatorios. No tocan IndexedDB ni la
 * red — reciben/devuelven datos planos.
 */

export const CATEGORIAS_RECORDATORIO = [
  "General",
  "Salud",
  "Documento",
  "Trámite",
  "Cumpleaños",
  "Hogar",
  "Trabajo",
] as const;

/** Tipos de documento comunes, para precargar el título del formulario. */
export const TIPOS_DOCUMENTO = [
  "DNI",
  "Pasaporte",
  "Licencia de conducir",
  "Seguro del auto",
  "VTV",
  "Otro",
] as const;

/** "yyyy-MM-dd" de hoy, en horario local. */
export function hoyISO(ref: Date = new Date()): string {
  const y = ref.getFullYear();
  const m = String(ref.getMonth() + 1).padStart(2, "0");
  const d = String(ref.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Días de diferencia entre `fecha` (yyyy-MM-dd) y hoy. Negativo = ya pasó. */
export function diasHasta(fecha: string, ref: Date = new Date()): number {
  return differenceInCalendarDays(parseISO(fecha), parseISO(hoyISO(ref)));
}

const diasEnMesDe = (year: number, mes0: number) => new Date(year, mes0 + 1, 0).getDate();

function partesDe(fecha: string): { y: number; m0: number; d: number } {
  const [y, m, d] = fecha.split("-").map(Number);
  return { y, m0: m - 1, d };
}

/** Día del mes de una fecha yyyy-MM-dd. */
export const diaDeFecha = (fecha: string): number => partesDe(fecha).d;

/**
 * Día del mes que "quiere" el recordatorio. Normalmente es el de `fecha`;
 * pero si `fecha` quedó recortada al fin de un mes corto (un 31 que cayó el 28
 * de febrero), `diaAncla` guarda el día original y es el que manda. Sólo se
 * respeta si `fecha` es justo ese día recortado: si no coincide (alguien la
 * editó a mano, o la movió otro dispositivo) se ignora.
 */
export function diaAnclaVigente(fecha: string, diaAncla?: number | null): number {
  const { y, m0, d } = partesDe(fecha);
  if (diaAncla != null && diaAncla > d && d === Math.min(diaAncla, diasEnMesDe(y, m0))) {
    return diaAncla;
  }
  return d;
}

/**
 * `fecha` más `n` períodos (meses o años), cayendo en `ancla` o, si ese mes
 * no lo tiene, en su último día. Se calcula siempre desde la fecha de partida
 * y no encadenando meses, para que el día no se vaya corriendo.
 */
function sumarPeriodos(
  fecha: string,
  repetir: Exclude<RepeticionRecordatorio, "ninguna">,
  n: number,
  ancla: number,
): string {
  const { y, m0 } = partesDe(fecha);
  const total = y * 12 + m0 + (repetir === "mensual" ? n : 12 * n);
  const y2 = Math.floor(total / 12);
  const m2 = total % 12;
  const dia = Math.min(ancla, diasEnMesDe(y2, m2));
  return `${String(y2).padStart(4, "0")}-${String(m2 + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** Próxima ocurrencia de una fecha que se repite mensual o anualmente. */
export function proximaFecha(
  fecha: string,
  repetir: RepeticionRecordatorio,
  diaAncla?: number | null,
): string {
  if (repetir === "ninguna") return fecha;
  return sumarPeriodos(fecha, repetir, 1, diaAnclaVigente(fecha, diaAncla));
}

/**
 * Si `fecha` ya pasó y el recordatorio se repite, la empuja hacia adelante
 * las veces que haga falta hasta que quede en el futuro (por si la app
 * estuvo mucho tiempo sin abrirse). Si no se repite, la deja igual — queda
 * "vencida" hasta que alguien la edite o la borre.
 */
export function avanzarSiVencida(
  fecha: string,
  repetir: RepeticionRecordatorio,
  ref: Date = new Date(),
  diaAncla?: number | null,
): string {
  if (repetir === "ninguna") return fecha;
  const ancla = diaAnclaVigente(fecha, diaAncla);
  let actual = fecha;
  let n = 0;
  while (diasHasta(actual, ref) < 0 && n < 1000) {
    n += 1;
    actual = sumarPeriodos(fecha, repetir, n, ancla);
  }
  return actual;
}
