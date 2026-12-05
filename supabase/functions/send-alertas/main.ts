// Supabase Edge Function: send-alertas (FUENTE — no se despliega tal cual).
//
// Manda por Web Push dos avisos a todos los dispositivos suscriptos:
//   { "tipo": "alerta" } → "Saldo en riesgo", sólo si el saldo estimado del mes
//                          llega a negativo (cron: 8:00 de Argentina).
//   { "tipo": "cierre" } → "Cierre del día": lo gastado hoy y lo previsto sin
//                          cumplir (cron: 21:00 de Argentina).
//
// Calcula con el MISMO código que la app (lib/riesgo.ts, lib/cierreDia.ts,
// lib/previsiones.ts), empaquetado en un solo archivo: `npm run build:alertas`
// genera `index.ts` (el que se despliega). No edites index.ts a mano.
//
// Usa la service role key (sólo existe en el servidor): las tablas están
// cerradas a la anon key. Variables: las mismas VAPID_* que send-recordatorios.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";
import {
  armarContexto,
  avisoCierreDelDia,
  avisoSaldoEnRiesgo,
  desdeMovimientos,
  type Aviso,
  type FilasServidor,
} from "../../../lib/alertasPush.ts";

declare const Deno: {
  env: { get: (k: string) => string | undefined };
  serve: (h: (req: Request) => Promise<Response>) => void;
};

interface PushSubscriptionRow {
  id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Base de las rutas en GitHub Pages. */
const BASE_APP = "/boveda-financiera";

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  webpush.setVapidDetails(
    `mailto:${Deno.env.get("VAPID_CONTACT_EMAIL")!}`,
    Deno.env.get("VAPID_PUBLIC_KEY")!,
    Deno.env.get("VAPID_PRIVATE_KEY")!,
  );

  let tipo: unknown;
  try {
    tipo = ((await req.json()) as { tipo?: unknown }).tipo;
  } catch {
    /* sin cuerpo */
  }
  if (tipo !== "alerta" && tipo !== "cierre") {
    return json({ ok: false, error: 'Mandá {"tipo":"alerta"} o {"tipo":"cierre"}.' }, 400);
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const ahora = Date.now();

  const leer = async (tabla: string, desdeFecha?: string) => {
    const q = supabase.from(tabla).select("*");
    const { data, error } = await (desdeFecha ? q.gte("fecha", desdeFecha) : q);
    if (error) throw new Error(`${tabla}: ${error.message}`);
    return data ?? [];
  };

  try {
    const configuracion = await leer("configuracion");
    const desde = desdeMovimientos(configuracion, ahora);
    const filas: FilasServidor = {
      configuracion,
      cuentas: await leer("cuentas"),
      transacciones: await leer("transacciones", desde),
      previsiones: await leer("previsiones"),
      suscripciones: await leer("suscripciones"),
      tarjetas: await leer("tarjetas"),
      deudas_tarjetas: await leer("deudas_tarjetas"),
      dias_trabajados: await leer("dias_trabajados"),
    };

    const contexto = armarContexto(filas, ahora);
    const aviso: Aviso | null = tipo === "alerta" ? avisoSaldoEnRiesgo(contexto) : avisoCierreDelDia(contexto);
    if (!aviso) return json({ ok: true, enviado: false });

    const subs = (await leer("push_subscriptions")) as PushSubscriptionRow[];
    const payload = JSON.stringify({ title: aviso.title, body: aviso.body, url: BASE_APP + aviso.url });
    let enviados = 0;
    for (const sub of subs) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
        enviados += 1;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await supabase.from("push_subscriptions").delete().eq("id", sub.id);
      }
    }
    return json({ ok: true, enviado: true, dispositivos: enviados, aviso: aviso.title });
  } catch (err) {
    return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
