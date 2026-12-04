import { getConfig, getTarifasTurno, setConfig } from "./config";
import { bovedaDB, CLAVE_SUELDO_DIAS_LIBRES, CLAVE_SUELDO_DOMINGOS } from "./db";
import { fechaIso, type ConfigSueldoDiario } from "./previsiones";

/**
 * Preferencias del sueldo diario automático del calendario. Viven en
 * `configuracion` (que ya se sincroniza), así que no hay tabla ni columna nueva.
 */

const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** ¿Es un "yyyy-MM-dd" que existe en el calendario? (descarta el 2026-13-40). */
function esFechaValida(valor: unknown): valor is string {
  if (typeof valor !== "string") return false;
  const m = RE_FECHA.exec(valor);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return fechaIso(d.getFullYear(), d.getMonth(), d.getDate()) === valor;
}

function leerDiasLibres(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const lista: unknown = JSON.parse(raw);
    if (!Array.isArray(lista)) return [];
    return [...new Set(lista.filter(esFechaValida))].sort();
  } catch {
    return [];
  }
}

/** Monto por día (la tarifa de turno completo), domingos y días sin sueldo. */
export async function getSueldoDiarioConfig(): Promise<ConfigSueldoDiario> {
  const [tarifas, domingos, libres] = await Promise.all([
    getTarifasTurno(),
    getConfig(CLAVE_SUELDO_DOMINGOS),
    getConfig(CLAVE_SUELDO_DIAS_LIBRES),
  ]);
  return {
    monto: tarifas.completo,
    domingos: domingos !== "0",
    diasLibres: leerDiasLibres(libres),
  };
}

/** Si los domingos también suman sueldo (por defecto sí). */
export async function setSueldoDomingos(incluir: boolean): Promise<void> {
  await setConfig(CLAVE_SUELDO_DOMINGOS, incluir ? "1" : "0");
}

/**
 * Saca el sueldo de un día (feriado, día que no se trabaja) o se lo vuelve a
 * poner. Vale para cualquier día del mes actual o de los siguientes (el mes se
 * ve entero); los meses que ya pasaron no se tocan. Aprovecha para descartar
 * los días libres de meses pasados, así la lista no crece para siempre.
 */
export async function alternarDiaSinSueldo(
  fecha: string,
  hoy: Date = new Date(),
): Promise<"sin_sueldo" | "con_sueldo"> {
  if (!esFechaValida(fecha)) throw new Error("La fecha no es válida.");
  const desde = fechaIso(hoy.getFullYear(), hoy.getMonth(), 1);
  if (fecha < desde) throw new Error("Ese día es de un mes que ya pasó.");

  return bovedaDB.transaction("rw", bovedaDB.configuracion, async () => {
    const vigentes = leerDiasLibres(await getConfig(CLAVE_SUELDO_DIAS_LIBRES)).filter((f) => f >= desde);
    const yaLibre = vigentes.includes(fecha);
    const nuevos = yaLibre ? vigentes.filter((f) => f !== fecha) : [...vigentes, fecha].sort();
    await setConfig(CLAVE_SUELDO_DIAS_LIBRES, JSON.stringify(nuevos));
    return yaLibre ? "con_sueldo" : "sin_sueldo";
  });
}
