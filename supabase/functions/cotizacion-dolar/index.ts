// Supabase Edge Function: cotizacion-dolar
//
// Lee la cotización del dólar de https://www.dolarsanjuan.com/ (compra y venta)
// y la devuelve como JSON con CORS abierto. Existe porque la app corre en el
// navegador (GitHub Pages) y ese sitio no manda cabeceras CORS ni tiene API:
// desde el navegador no se puede leer directo.
//
// No usa secrets ni la service role key: la cotización es un dato público. Se
// despliega con el verify JWT por defecto; la app la llama con su sesión (o la
// anon key). Ver README.md en esta carpeta.
//
// El parser (`parsearDolarSanJuan`) es puro y se prueba desde lib/ (Node), por
// eso el `Deno.serve` del final sólo corre dentro de Deno.

const FUENTE = "https://www.dolarsanjuan.com/";

export interface Cotizacion {
  compra: number;
  venta: number;
}

export interface RespuestaCotizacion {
  fuente: "dolarsanjuan.com";
  dolar: Cotizacion;
  euro: Cotizacion | null;
  /** Texto tal cual lo publica la página, por ejemplo "4/12/26 - 18:08". */
  actualizado: string | null;
}

/** "$1.610" → 1610, "1.610,50" → 1610.5. NaN si no es un número. */
export function parsearMonto(texto: string): number {
  const limpio = texto.replace(/[^\d.,]/g, "").replace(/\./g, "").replace(",", ".");
  return limpio === "" ? Number.NaN : Number(limpio);
}

function leerBloque(bloque: string): Cotizacion | null {
  const monto = (etiqueta: string) => {
    const m = new RegExp(String.raw`<p>\s*${etiqueta}\s*</p>\s*<h1[^>]*>\s*([^<]+?)\s*</h1>`, "i").exec(bloque);
    return m ? parsearMonto(m[1]) : Number.NaN;
  };
  const compra = monto("Compra");
  const venta = monto("Venta");
  // Un valor fuera de rango suele ser un cambio de diseño de la página: mejor fallar que guardar basura.
  const razonable = (n: number) => Number.isFinite(n) && n > 1 && n < 1_000_000;
  return razonable(compra) && razonable(venta) && venta >= compra ? { compra, venta } : null;
}

/** Extrae el dólar (y el euro, si está) del HTML de dolarsanjuan.com. Null si no encuentra el dólar. */
export function parsearDolarSanJuan(html: string): RespuestaCotizacion | null {
  const inicioDolar = html.search(/id=["']f-dolar["']/i);
  if (inicioDolar < 0) return null;
  const inicioEuro = html.search(/id=["']f-euro["']/i);
  const bloqueDolar = html.slice(inicioDolar, inicioEuro > inicioDolar ? inicioEuro : undefined);
  const dolar = leerBloque(bloqueDolar);
  if (!dolar) return null;
  const euro = inicioEuro > 0 ? leerBloque(html.slice(inicioEuro)) : null;
  const act = /Actualizado el\s+([^<]+?)\s*hs/i.exec(bloqueDolar);
  return { fuente: "dolarsanjuan.com", dolar, euro, actualizado: act ? act[1].replace(/\s+/g, " ") : null };
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
  });

export async function manejar(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const r = await fetch(FUENTE, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; Huella/1.0)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return json({ error: `dolarsanjuan.com respondió ${r.status}` }, 502);
    const datos = parsearDolarSanJuan(await r.text());
    if (!datos) return json({ error: "No se pudo leer la cotización: la página cambió de formato." }, 502);
    return json(datos);
  } catch {
    return json({ error: "No se pudo consultar dolarsanjuan.com." }, 502);
  }
}

declare const Deno: { serve: (h: (req: Request) => Promise<Response>) => void } | undefined;
if (typeof Deno !== "undefined") Deno.serve(manejar);
