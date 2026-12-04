import type { Prevision, RepeticionPrevision, TipoPrevision } from "./db";
import { fechaIso, diasEnMes } from "./previsiones";

/**
 * Previsiones típicas de Argentina que se sugieren con un toque: el monto lo
 * pone cada uno (depende del sueldo o de la categoría), la fecha y la
 * repetición ya vienen resueltas.
 */
export interface SugeridaArgentina {
  id: string;
  titulo: string;
  tipo: Extract<TipoPrevision, "ingreso" | "gasto">;
  /** Mes (1-12) y día en que cae; con `repetir: "mensual"` el mes sólo fija el arranque. */
  mes: number;
  dia: number;
  repetir: RepeticionPrevision;
  detalle: string;
}

export const SUGERIDAS_ARGENTINA: SugeridaArgentina[] = [
  {
    id: "aguinaldo-1",
    titulo: "Aguinaldo (1ª cuota)",
    tipo: "ingreso",
    mes: 6,
    dia: 30,
    repetir: "anual",
    detalle: "Medio sueldo, se paga hasta el 30 de junio.",
  },
  {
    id: "aguinaldo-2",
    titulo: "Aguinaldo (2ª cuota)",
    tipo: "ingreso",
    mes: 12,
    dia: 18,
    repetir: "anual",
    detalle: "Medio sueldo, se paga hasta el 18 de diciembre.",
  },
  {
    id: "monotributo",
    titulo: "Monotributo",
    tipo: "gasto",
    mes: 1,
    dia: 20,
    repetir: "mensual",
    detalle: "Cuota mensual, vence el 20 de cada mes.",
  },
];

/** Próxima fecha ("yyyy-MM-dd") de la sugerencia, de hoy en adelante. */
export function fechaDeSugerida(s: SugeridaArgentina, hoy: Date = new Date()): string {
  const anio = hoy.getFullYear();
  const mesActual = hoy.getMonth(); // 0-11
  const candidata = (y: number, m0: number) => fechaIso(y, m0, Math.min(s.dia, diasEnMes(y, m0)));
  const hoyIso = fechaIso(anio, mesActual, hoy.getDate());

  if (s.repetir === "mensual") {
    const f = candidata(anio, mesActual);
    return f >= hoyIso ? f : candidata(mesActual === 11 ? anio + 1 : anio, (mesActual + 1) % 12);
  }
  const f = candidata(anio, s.mes - 1);
  return f >= hoyIso ? f : candidata(anio + 1, s.mes - 1);
}

/** Las sugerencias que todavía no cargaste (por título) ni descartaste. */
export function sugeridasPendientes(
  previsiones: Prevision[],
  descartadas: readonly string[] = [],
): SugeridaArgentina[] {
  const titulos = new Set(previsiones.filter((p) => !p.eliminado).map((p) => p.titulo.trim().toLowerCase()));
  return SUGERIDAS_ARGENTINA.filter(
    (s) => !descartadas.includes(s.id) && !titulos.has(s.titulo.toLowerCase()),
  );
}
