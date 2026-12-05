import {
  CLAVE_SUELDO_AJUSTE,
  CLAVE_SUELDO_ARRASTRE_DESDE,
  CLAVE_SUELDO_DIAS_LIBRES,
  CLAVE_SUELDO_DOMINGOS,
  CLAVE_SUELDO_FERIADOS_TRABAJADOS,
  CLAVE_TARIFA_MEDIO_TURNO,
  CLAVE_TARIFA_TURNO_COMPLETO,
} from "./clavesConfig";
import { FERIADOS } from "./feriados";
import { fechaIso, type ConfigSueldoDiario } from "./previsiones";

/**
 * Armado puro de la configuración del sueldo diario a partir de los valores de
 * `configuracion`. Sin Dexie: lo usan la app (`lib/sueldoDiario.ts`) y la Edge
 * Function de alertas, para que los dos lean la config igual.
 */

export const TARIFA_MEDIO_TURNO_DEFAULT = 20000;
export const TARIFA_TURNO_COMPLETO_DEFAULT = 40000;

/** Tarifas por día. Nunca 0/NaN: lo inválido cae al valor por defecto. */
export function tarifasTurnoDe(medioRaw: string | undefined, completoRaw: string | undefined): { medio: number; completo: number } {
  const medio = Number(medioRaw);
  const completo = Number(completoRaw);
  return {
    medio: Number.isFinite(medio) && medio > 0 ? medio : TARIFA_MEDIO_TURNO_DEFAULT,
    completo: Number.isFinite(completo) && completo > 0 ? completo : TARIFA_TURNO_COMPLETO_DEFAULT,
  };
}

const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** ¿Es un "yyyy-MM-dd" que existe en el calendario? (descarta el 2026-13-40). */
export function esFechaValida(valor: unknown): valor is string {
  if (typeof valor !== "string") return false;
  const m = RE_FECHA.exec(valor);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return fechaIso(d.getFullYear(), d.getMonth(), d.getDate()) === valor;
}

export function leerListaFechas(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const lista: unknown = JSON.parse(raw);
    if (!Array.isArray(lista)) return [];
    return [...new Set(lista.filter(esFechaValida))].sort();
  } catch {
    return [];
  }
}

function numeroOCero(raw: string | undefined): number {
  const n = Number(raw);
  return raw !== undefined && raw !== "" && Number.isFinite(n) ? n : 0;
}

/** Días marcados como medio turno o turno completo en la Cuenta sueldo: fecha → monto de ese día. */
export function diasMarcadosDe(
  filas: readonly { fecha: string; turno: string; monto: number }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of filas) {
    if ((f.turno === "medio" || f.turno === "completo") && f.monto > 0 && esFechaValida(f.fecha)) out[f.fecha] = f.monto;
  }
  return out;
}

/**
 * `leer(clave)` devuelve el valor guardado en `configuracion` (o undefined);
 * `diasTrabajados` son las filas de la Cuenta sueldo (opcional).
 */
export function construirConfigSueldoDiario(
  leer: (clave: string) => string | undefined,
  diasTrabajados: readonly { fecha: string; turno: string; monto: number }[] = [],
): ConfigSueldoDiario {
  const tarifas = tarifasTurnoDe(leer(CLAVE_TARIFA_MEDIO_TURNO), leer(CLAVE_TARIFA_TURNO_COMPLETO));
  const arrastre = leer(CLAVE_SUELDO_ARRASTRE_DESDE);
  return {
    monto: tarifas.completo,
    domingos: leer(CLAVE_SUELDO_DOMINGOS) !== "0",
    diasLibres: leerListaFechas(leer(CLAVE_SUELDO_DIAS_LIBRES)),
    feriados: Object.keys(FERIADOS),
    feriadosTrabajados: leerListaFechas(leer(CLAVE_SUELDO_FERIADOS_TRABAJADOS)),
    montoTurno: tarifas.medio,
    arrastreDesde: arrastre && esFechaValida(arrastre) ? arrastre : undefined,
    diasMarcados: diasMarcadosDe(diasTrabajados),
    ajuste: numeroOCero(leer(CLAVE_SUELDO_AJUSTE)),
  };
}

/** Desde cuándo hay que leer los cobros de sueldo: hoy, o el inicio del arrastre si es anterior. */
export function inicioCobrosSueldo(config: ConfigSueldoDiario, hoy: Date = new Date()): string {
  const inicioDelDia = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const a = config.arrastreDesde ? new Date(config.arrastreDesde + "T00:00:00") : null;
  return (a && !Number.isNaN(a.getTime()) && a < inicioDelDia ? a : inicioDelDia).toISOString();
}
