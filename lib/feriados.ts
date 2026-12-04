/**
 * Feriados nacionales y días no laborables de Argentina, para el calendario.
 * Datos fijos: no hay API. Hay que agregar cada año cuando se publique (el
 * Gobierno decreta los puentes turísticos por decreto, y suele hacerlo a fin
 * del año anterior).
 *
 * Fuentes: argentina.gob.ar (calendario oficial) y la Ley 27.399, que mueve
 * los trasladables: martes/miércoles al lunes anterior, jueves/viernes al
 * lunes siguiente.
 *
 * Pendiente de 2027: los días no laborables con fines turísticos (todavía no
 * decretados) y el traslado del 20/11 (Soberanía Nacional), que cae sábado.
 */

export type TipoFeriado = "feriado" | "no_laborable";

export interface Feriado {
  nombre: string;
  /** "no_laborable": el empleador decide si se trabaja (no es feriado pago doble). */
  tipo: TipoFeriado;
}

const f = (nombre: string): Feriado => ({ nombre, tipo: "feriado" });
const nl = (nombre: string): Feriado => ({ nombre, tipo: "no_laborable" });

/** Fecha "yyyy-MM-dd" → feriado. */
export const FERIADOS: Readonly<Record<string, Feriado>> = {
  // 2026 (desde diciembre; lo anterior ya pasó)
  "2026-12-07": nl("Puente turístico"),
  "2026-12-08": f("Inmaculada Concepción de María"),
  "2026-12-25": f("Navidad"),

  // 2027
  "2027-01-01": f("Año Nuevo"),
  "2027-02-08": f("Carnaval"),
  "2027-02-09": f("Carnaval"),
  "2027-03-24": f("Día de la Memoria por la Verdad y la Justicia"),
  "2027-03-25": nl("Jueves Santo"),
  "2027-03-26": f("Viernes Santo"),
  "2027-04-02": f("Día del Veterano y de los Caídos en Malvinas"),
  "2027-05-01": f("Día del Trabajador"),
  "2027-05-25": f("Día de la Revolución de Mayo"),
  "2027-06-20": f("Paso a la Inmortalidad del Gral. Belgrano"),
  "2027-06-21": f("Paso a la Inmortalidad del Gral. Güemes"),
  "2027-07-09": f("Día de la Independencia"),
  "2027-08-16": f("Paso a la Inmortalidad del Gral. San Martín"),
  "2027-10-11": f("Día del Respeto a la Diversidad Cultural"),
  "2027-11-20": f("Día de la Soberanía Nacional"),
  "2027-12-08": f("Inmaculada Concepción de María"),
  "2027-12-25": f("Navidad"),
};

/** Los feriados de un año, ordenados por fecha. */
export function feriadosDelAnio(anio: number): [string, Feriado][] {
  return Object.entries(FERIADOS)
    .filter(([fecha]) => fecha.startsWith(`${anio}-`))
    .sort(([a], [b]) => a.localeCompare(b));
}
