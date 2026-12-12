// Supabase Edge Function: send-recordatorios
//
// Corre server-side (Deno), disparada por un cron de pg_cron todos los días
// a las 8hs de Argentina (11:00 UTC, sin horario de verano). Revisa los
// recordatorios activos, decide cuáles corresponden avisar hoy (mismo
// algoritmo que lib/recordatorios.ts + lib/actions.ts del lado cliente) y les
// manda una notificación push real a todos los dispositivos suscriptos.
//
// No requiere ninguna secret nueva además de las que Supabase ya inyecta
// automáticamente (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) — sólo hay que
// setear VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_CONTACT_EMAIL. Ver
// README.md en esta misma carpeta para los pasos de deploy.
//
// Usa la service role key (sólo existe del lado del servidor, nunca viaja a
// la app) porque las tablas están cerradas a la anon key pública: sólo
// aceptan usuarios autenticados, y esta función no es un usuario.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";
import { differenceInCalendarDays, parseISO } from "npm:date-fns@4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;
const VAPID_CONTACT_EMAIL = Deno.env.get("VAPID_CONTACT_EMAIL")!;

webpush.setVapidDetails(
  `mailto:${VAPID_CONTACT_EMAIL}`,
  VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY,
);

interface Recordatorio {
  id: number;
  user_id: string;
  titulo: string;
  fecha: string; // yyyy-MM-dd
  repetir: "ninguna" | "mensual" | "anual";
  dias_aviso: number;
  activo: boolean;
  eliminado: boolean | null;
  ultimo_push_fecha: string | null;
  /** Día original (29-31) cuando `fecha` quedó recortada; ver lib/recordatorios.ts. */
  dia_ancla: number | null;
}

interface PushSubscriptionRow {
  id: number;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** "yyyy-MM-dd" de hoy en horario de Argentina (UTC-3, sin DST). */
function hoyArgentinaISO(): string {
  const ahoraUtc = new Date();
  const ars = new Date(ahoraUtc.getTime() - 3 * 60 * 60 * 1000);
  const y = ars.getUTCFullYear();
  const m = String(ars.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ars.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function diasHasta(fecha: string, hoyISO: string): number {
  return differenceInCalendarDays(parseISO(fecha), parseISO(hoyISO));
}

const diasEnMesDe = (year: number, mes0: number) => new Date(Date.UTC(year, mes0 + 1, 0)).getUTCDate();

function partesDe(fecha: string): { y: number; m0: number; d: number } {
  const [y, m, d] = fecha.split("-").map(Number);
  return { y, m0: m - 1, d };
}

// Mismo criterio que lib/recordatorios.ts::diaAnclaVigente del cliente.
function diaAnclaVigente(fecha: string, diaAncla: number | null): number {
  const { y, m0, d } = partesDe(fecha);
  if (diaAncla != null && diaAncla > d && d === Math.min(diaAncla, diasEnMesDe(y, m0))) {
    return diaAncla;
  }
  return d;
}

function sumarPeriodos(fecha: string, repetir: "mensual" | "anual", n: number, ancla: number): string {
  const { y, m0 } = partesDe(fecha);
  const total = y * 12 + m0 + (repetir === "mensual" ? n : 12 * n);
  const y2 = Math.floor(total / 12);
  const m2 = total % 12;
  const dia = Math.min(ancla, diasEnMesDe(y2, m2));
  return `${String(y2).padStart(4, "0")}-${String(m2 + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

// Mismo algoritmo que lib/recordatorios.ts::avanzarSiVencida del cliente.
function avanzarSiVencida(
  fecha: string,
  repetir: Recordatorio["repetir"],
  hoyISO: string,
  diaAncla: number | null,
): string {
  if (repetir === "ninguna") return fecha;
  const ancla = diaAnclaVigente(fecha, diaAncla);
  let actual = fecha;
  let n = 0;
  while (diasHasta(actual, hoyISO) < 0 && n < 1000) {
    n += 1;
    actual = sumarPeriodos(fecha, repetir, n, ancla);
  }
  return actual;
}

Deno.serve(async (req) => {
  // La anon key es pública: sin esto cualquiera podría disparar los avisos.
  const secreto = Deno.env.get("CRON_SECRET");
  if (secreto && req.headers.get("x-cron-secret") !== secreto) {
    return new Response(JSON.stringify({ ok: false, error: "No autorizado" }), { status: 401 });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  const hoyISO = hoyArgentinaISO();

  const { data: recordatorios, error: errRec } = await supabase
    .from("recordatorios")
    .select("id, user_id, titulo, fecha, repetir, dias_aviso, activo, eliminado, ultimo_push_fecha, dia_ancla")
    .eq("activo", true)
    .or("eliminado.is.null,eliminado.eq.false")
    .returns<Recordatorio[]>();

  if (errRec) {
    return new Response(JSON.stringify({ ok: false, error: errRec.message }), { status: 500 });
  }

  // Cada recordatorio se avisa SÓLO a los dispositivos de su dueño.
  const paraAvisar: { id: number; user_id: string; titulo: string; fechaVigente: string }[] = [];

  for (const r of recordatorios ?? []) {
    const ancla = diaAnclaVigente(r.fecha, r.dia_ancla);
    const fechaVigente = avanzarSiVencida(r.fecha, r.repetir, hoyISO, r.dia_ancla);
    // Fecha recortada (un 31 en un mes corto): recordar el día original.
    const recortada = r.repetir !== "ninguna" && ancla > partesDe(fechaVigente).d;
    const dias = diasHasta(fechaVigente, hoyISO);
    const corresponde = dias >= 0 && dias <= r.dias_aviso;
    const yaAvisado = r.ultimo_push_fecha === fechaVigente;

    if (fechaVigente !== r.fecha || (corresponde && !yaAvisado)) {
      await supabase
        .from("recordatorios")
        .update({
          fecha: fechaVigente,
          ...(recortada && r.dia_ancla !== ancla ? { dia_ancla: ancla } : {}),
          ultimo_push_fecha: corresponde ? fechaVigente : r.ultimo_push_fecha,
          last_updated: new Date().toISOString(),
        })
        // Los ids se repiten entre usuarios: la fila es (user_id, id).
        .eq("id", r.id)
        .eq("user_id", r.user_id);
    }

    if (corresponde && !yaAvisado) {
      paraAvisar.push({ id: r.id, user_id: r.user_id, titulo: r.titulo, fechaVigente });
    }
  }

  if (paraAvisar.length === 0) {
    return new Response(JSON.stringify({ ok: true, avisados: 0 }), { status: 200 });
  }

  const { data: subs, error: errSubs } = await supabase
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .returns<PushSubscriptionRow[]>();

  if (errSubs) {
    return new Response(JSON.stringify({ ok: false, error: errSubs.message }), { status: 500 });
  }

  let enviados = 0;
  for (const sub of subs ?? []) {
    const pushSub = {
      endpoint: sub.endpoint,
      keys: { p256dh: sub.p256dh, auth: sub.auth },
    };

    for (const r of paraAvisar.filter((p) => p.user_id === sub.user_id)) {
      const payload = JSON.stringify({
        title: "👣 Huella",
        body: r.titulo,
        url: "/boveda-financiera/recordatorios/",
      });
      try {
        await webpush.sendNotification(pushSub, payload);
        enviados += 1;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // Suscripción vencida/inválida — se borra para no reintentar en vano.
          await supabase.from("push_subscriptions").delete().eq("id", sub.id).eq("user_id", sub.user_id);
        }
      }
    }
  }

  return new Response(
    JSON.stringify({ ok: true, avisados: paraAvisar.length, notificacionesEnviadas: enviados }),
    { status: 200 },
  );
});
