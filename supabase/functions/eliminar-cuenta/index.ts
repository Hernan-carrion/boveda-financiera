// Supabase Edge Function: eliminar-cuenta
//
// Borra TODOS los datos del usuario que la llama (las 19 tablas de la app y sus
// suscripciones push) y después su usuario de Supabase Auth. Usa la service role
// key (que Supabase inyecta sola) porque un usuario no puede borrarse a sí mismo
// desde el navegador. La identidad sale del JWT de la llamada: nunca de un
// parámetro, así nadie puede borrar la cuenta de otro.
//
// Se despliega con "Verify JWT" activado (por defecto). Ver README.md.

import { createClient } from "npm:@supabase/supabase-js@2";

const TABLAS = [
  "cuentas", "transacciones", "tarjetas", "deudas_tarjetas", "inversiones",
  "prestamos", "presupuestos", "suscripciones", "metas_ahorro", "configuracion",
  "compras_tarjeta", "dias_trabajados", "proyectos", "tareas", "recordatorios",
  "notas", "habitos", "habito_registros", "previsiones", "push_subscriptions",
];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ ok: false, error: "Método no permitido" }, 405);

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return responder({ ok: false, error: "Sin sesión" }, 401);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: quien, error: errorUsuario } = await admin.auth.getUser(jwt);
  if (errorUsuario || !quien.user) return responder({ ok: false, error: "Sesión inválida" }, 401);

  const cuerpo = await req.json().catch(() => ({}));
  if (cuerpo?.confirmar !== true) return responder({ ok: false, error: "Falta la confirmación" }, 400);

  const uid = quien.user.id;
  for (const tabla of TABLAS) {
    const { error } = await admin.from(tabla).delete().eq("user_id", uid);
    if (error) return responder({ ok: false, error: `No se pudo borrar ${tabla}` }, 500);
  }
  const { error: errorBorrado } = await admin.auth.admin.deleteUser(uid);
  if (errorBorrado) return responder({ ok: false, error: "No se pudo borrar el usuario" }, 500);

  return responder({ ok: true });
});
