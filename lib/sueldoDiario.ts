import { getConfig, setConfig } from "./config";
import {
  bovedaDB,
  CLAVE_SUELDO_ARRASTRE_DESDE,
  CLAVE_SUELDO_DIAS_LIBRES,
  CLAVE_SUELDO_DOMINGOS,
  CLAVE_SUELDO_FERIADOS_TRABAJADOS,
  CLAVE_TARIFA_MEDIO_TURNO,
  CLAVE_TARIFA_TURNO_COMPLETO,
} from "./db";
import { FERIADOS } from "./feriados";
import { fechaIso, type ConfigSueldoDiario } from "./previsiones";
import { construirConfigSueldoDiario, esFechaValida, leerListaFechas } from "./sueldoDiarioConfig";

export { inicioCobrosSueldo } from "./sueldoDiarioConfig";

/**
 * Preferencias del sueldo diario automático del calendario. Viven en
 * `configuracion` (que ya se sincroniza), así que no hay tabla ni columna nueva.
 */

/** Monto por día (la tarifa de turno completo), domingos, días sin sueldo y feriados. */
export async function getSueldoDiarioConfig(): Promise<ConfigSueldoDiario> {
  const claves = [
    CLAVE_TARIFA_MEDIO_TURNO,
    CLAVE_TARIFA_TURNO_COMPLETO,
    CLAVE_SUELDO_DOMINGOS,
    CLAVE_SUELDO_DIAS_LIBRES,
    CLAVE_SUELDO_FERIADOS_TRABAJADOS,
    CLAVE_SUELDO_ARRASTRE_DESDE,
  ];
  const [valores, dias] = await Promise.all([
    Promise.all(claves.map(async (c) => [c, await getConfig(c)] as const)).then((e) => new Map(e)),
    bovedaDB.dias_trabajados.toArray(),
  ]);
  return construirConfigSueldoDiario((c) => valores.get(c), dias);
}

/**
 * Prende o apaga el arrastre del sueldo. Al prenderlo la cuenta empieza en
 * `desde` (por defecto hoy): lo cobrado desde ese día cuenta, lo anterior no.
 */
export async function setArrastreSueldo(activo: boolean, desde: string = fechaDeHoy()): Promise<void> {
  if (activo && !esFechaValida(desde)) throw new Error("La fecha no es válida.");
  await setConfig(CLAVE_SUELDO_ARRASTRE_DESDE, activo ? desde : "");
}

function fechaDeHoy(): string {
  const h = new Date();
  return fechaIso(h.getFullYear(), h.getMonth(), h.getDate());
}

/** Si los domingos también suman sueldo (por defecto sí). */
export async function setSueldoDomingos(incluir: boolean): Promise<void> {
  await setConfig(CLAVE_SUELDO_DOMINGOS, incluir ? "1" : "0");
}

/**
 * Cambia el sueldo de un día y devuelve cómo quedó. En un día común saca o
 * vuelve a poner el sueldo (lista de días libres). En un feriado, que por
 * defecto no suma, lo marca o desmarca como trabajado. Vale para cualquier día
 * del mes actual o de los siguientes (el mes se ve entero); los meses que ya
 * pasaron no se tocan. Aprovecha para descartar las fechas de meses pasados,
 * así las listas no crecen para siempre.
 */
export async function alternarDiaSinSueldo(
  fecha: string,
  hoy: Date = new Date(),
): Promise<"sin_sueldo" | "con_sueldo"> {
  if (!esFechaValida(fecha)) throw new Error("La fecha no es válida.");
  const desde = fechaIso(hoy.getFullYear(), hoy.getMonth(), 1);
  if (fecha < desde) throw new Error("Ese día es de un mes que ya pasó.");

  const esFeriado = fecha in FERIADOS;
  const clave = esFeriado ? CLAVE_SUELDO_FERIADOS_TRABAJADOS : CLAVE_SUELDO_DIAS_LIBRES;

  return bovedaDB.transaction("rw", bovedaDB.configuracion, async () => {
    const vigentes = leerListaFechas(await getConfig(clave)).filter((f) => f >= desde);
    const estaEnLista = vigentes.includes(fecha);
    const nuevos = estaEnLista ? vigentes.filter((f) => f !== fecha) : [...vigentes, fecha].sort();
    await setConfig(clave, JSON.stringify(nuevos));
    // En la lista de libres estar = sin sueldo; en la de feriados trabajados estar = con sueldo.
    const conSueldo = esFeriado ? !estaEnLista : estaEnLista;
    return conSueldo ? "con_sueldo" : "sin_sueldo";
  });
}
