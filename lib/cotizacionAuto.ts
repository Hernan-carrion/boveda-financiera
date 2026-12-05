import { getConfig, setConfig, setCotizacionUSD } from "./config";
import { CLAVE_COTIZACION_ACTUALIZADA, CLAVE_COTIZACION_AUTO } from "./db";
import { supabase } from "./supabase";

/**
 * Cotización del dólar automática: la Edge Function `cotizacion-dolar` lee
 * dolarsanjuan.com y la app guarda el valor de VENTA como su cotización (la
 * misma que usan el patrimonio y las metas). Si algo falla se queda con la
 * última guardada: nunca se pisa con un valor dudoso.
 */

export const MINUTOS_ENTRE_ACTUALIZACIONES = 30;

export type EstadoCotizacion =
  | "actualizada"
  | "reciente"
  | "desactivada"
  | "sin_nube"
  | "error";

export interface ResultadoCotizacion {
  estado: EstadoCotizacion;
  venta?: number;
  mensaje?: string;
}

/** Llama a la función y devuelve su cuerpo (o tira el error). Se inyecta en los tests. */
export type Invocador = () => Promise<unknown>;

const invocarFuncion: Invocador = async () => {
  if (!supabase) throw new Error("La nube no está configurada.");
  const { data, error } = await supabase.functions.invoke("cotizacion-dolar");
  if (error) throw new Error(error.message);
  return data;
};

/** La venta del dólar de la respuesta de la función, o null si no es un número razonable. */
export function ventaDeLaRespuesta(data: unknown): number | null {
  const venta = (data as { dolar?: { venta?: unknown; compra?: unknown } } | null)?.dolar?.venta;
  const compra = (data as { dolar?: { compra?: unknown } } | null)?.dolar?.compra;
  if (typeof venta !== "number" || !Number.isFinite(venta) || venta <= 1 || venta >= 1_000_000) return null;
  if (typeof compra === "number" && compra > venta) return null;
  return venta;
}

/** ¿Está prendida la cotización automática? (por defecto sí) */
export async function getCotizacionAuto(): Promise<boolean> {
  return (await getConfig(CLAVE_COTIZACION_AUTO)) !== "0";
}

export async function setCotizacionAuto(activa: boolean): Promise<void> {
  await setConfig(CLAVE_COTIZACION_AUTO, activa ? "1" : "0");
}

/** Cuándo se actualizó sola por última vez, o null. */
export async function getCotizacionActualizada(): Promise<Date | null> {
  const raw = await getConfig(CLAVE_COTIZACION_ACTUALIZADA);
  const d = raw ? new Date(raw) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

export async function actualizarCotizacionAuto(
  opciones: { forzar?: boolean; ahora?: Date; invocar?: Invocador; hayNube?: boolean } = {},
): Promise<ResultadoCotizacion> {
  const { forzar = false, ahora = new Date(), invocar = invocarFuncion } = opciones;
  const hayNube = opciones.hayNube ?? supabase != null;

  if (!(await getCotizacionAuto())) return { estado: "desactivada" };
  if (!hayNube) return { estado: "sin_nube", mensaje: "Hace falta la nube para actualizarla sola." };

  if (!forzar) {
    const ultima = await getCotizacionActualizada();
    if (ultima && ahora.getTime() - ultima.getTime() < MINUTOS_ENTRE_ACTUALIZACIONES * 60_000) {
      return { estado: "reciente" };
    }
  }

  try {
    const venta = ventaDeLaRespuesta(await invocar());
    if (venta == null) throw new Error("La cotización recibida no es válida.");
    await setCotizacionUSD(venta);
    await setConfig(CLAVE_COTIZACION_ACTUALIZADA, ahora.toISOString());
    return { estado: "actualizada", venta };
  } catch (err) {
    return { estado: "error", mensaje: err instanceof Error ? err.message : "No se pudo actualizar la cotización." };
  }
}
