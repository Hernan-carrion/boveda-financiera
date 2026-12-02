import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Cliente de Supabase para la sincronización opcional en la nube.
 *
 * La app es local-first: si las variables NEXT_PUBLIC_SUPABASE_* no están
 * definidas, `supabase` es `null` y todo sigue funcionando contra IndexedDB.
 * Como el export es estático, las env vars se inyectan en tiempo de build.
 */

/**
 * Acepta que peguen la "Project URL" o la "REST URL": normaliza
 * `https://xxx.supabase.co/rest/v1/` → `https://xxx.supabase.co`.
 */
function normalizarUrl(u?: string): string | undefined {
  if (!u) return undefined;
  return u
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/rest\/v1$/, "")
    .replace(/\/+$/, "");
}

const url = normalizarUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

export const supabaseEnabled = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = supabaseEnabled
  ? createClient(url as string, anonKey as string, {
      auth: {
        // Sesión de la cuenta de Supabase (ver lib/sesion.ts): el navegador
        // conserva el token y lo renueva solo. Sin sesión el cliente actúa
        // como anónimo, y la nube puede estar cerrada a anónimos.
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;

export default supabase;
