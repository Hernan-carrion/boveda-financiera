// Supabase Edge Function: send-alertas (FUENTE — no se despliega tal cual).
//
// Manda por Web Push dos avisos a todos los dispositivos suscriptos:
// Cada usuario recibe SÓLO el aviso calculado con sus propios datos, en sus
// propios dispositivos (ver agruparSuscripcionesPorUsuario).
//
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
  agruparSuscripcionesPorUsuario,
  type FilasServidor,
  type SuscripcionPush,
} from "../../../lib/alertasPush.ts";

declare const Deno: {
  env: { get: (k: string) => string | undefined };
  serve: (h: (req: Request) => Promise<Response>) => void;
};

/** Base de las rutas en GitHub Pages. */
const BASE_APP = "/boveda-financiera";

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  // La anon key es pública: sin esto cualquiera podría disparar los avisos.
  const secreto = Deno.env.get("CRON_SECRET");
  if (secreto && req.headers.get("x-cron-secret") !== secreto) return json({ ok: false, error: "No autorizado" }, 401);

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

  const leer = async (tabla: string, usuario?: string, desdeFecha?: string) => {
    let q = supabase.from(tabla).select("*");
    if (usuario) q = q.eq("user_id", usuario);
    if (desdeFecha) q = q.gte("fecha", desdeFecha);
    const { data, error } = await q;
    if (error) throw new Error(`${tabla}: ${error.message}`);
    return data ?? [];
  };

  /** Calcula y manda el aviso de UN usuario a SUS dispositivos. Devuelve el título o null si no hay aviso. */
  const avisarUsuario = async (usuario: string, subs: SuscripcionPush[]) => {
    const configuracion = await leer("configuracion", usuario);
    const desde = desdeMovimientos(configuracion, ahora);
    const filas: FilasServidor = {
      configuracion,
      cuentas: await leer("cuentas", usuario),
      transacciones: await leer("transacciones", usuario, desde),
      previsiones: await leer("previsiones", usuario),
      suscripciones: await leer("suscripciones", usuario),
      tarjetas: await leer("tarjetas", usuario),
      deudas_tarjetas: await leer("deudas_tarjetas", usuario),
      dias_trabajados: await leer("dias_trabajados", usuario),
    };
    const contexto = armarContexto(filas, ahora);
    const aviso: Aviso | null = tipo === "alerta" ? avisoSaldoEnRiesgo(contexto) : avisoCierreDelDia(contexto);
    if (!aviso) return { aviso: null, enviados: 0 };

    const payload = JSON.stringify({ title: aviso.title, body: aviso.body, url: BASE_APP + aviso.url });
    let enviados = 0;
    for (const sub of subs) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
        enviados += 1;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await supabase.from("push_subscriptions").delete().eq("id", sub.id).eq("user_id", usuario);
        }
      }
    }
    return { aviso, enviados };
  };

  try {
    const suscripciones = (await leer("push_subscriptions")) as SuscripcionPush[];
    let usuarios = 0;
    let dispositivos = 0;
    let fallidos = 0;
    for (const [usuario, subs] of agruparSuscripcionesPorUsuario(suscripciones)) {
      // Un usuario con datos rotos no frena el aviso de los demás.
      try {
        const r = await avisarUsuario(usuario, subs);
        if (r.aviso) {
          usuarios += 1;
          dispositivos += r.enviados;
        }
      } catch {
        fallidos += 1;
      }
    }
    return json({ ok: true, enviado: usuarios > 0, usuarios, dispositivos, fallidos });
  } catch (err) {
    return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
