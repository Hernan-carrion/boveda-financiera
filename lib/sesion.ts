import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { fijarUsuarioActivo } from "./usuarioLocal";

/**
 * Sesión con la nube (Supabase Auth). La app sigue funcionando sin sesión
 * contra IndexedDB; la sesión sólo hace falta para sincronizar cuando la nube
 * está cerrada a usuarios anónimos (ver supabase_sync_schema.sql).
 *
 * Nunca se guarda ni se muestra la contraseña: sólo viaja a Supabase en el
 * inicio de sesión, y el navegador conserva el token que devuelve.
 */

/** Traduce los errores de inicio de sesión más comunes a algo entendible. */
export function traducirErrorAuth(mensaje: string): string {
  if (/invalid login credentials/i.test(mensaje)) return "Email o contraseña incorrectos.";
  if (/email not confirmed/i.test(mensaje)) {
    return "El email todavía no está confirmado: confirmalo desde Supabase (Authentication → Users).";
  }
  if (/rate limit|too many requests/i.test(mensaje)) {
    return "Demasiados intentos seguidos. Esperá unos minutos y probá de nuevo.";
  }
  if (/fetch|network|load failed/i.test(mensaje)) {
    return "No se pudo conectar con Supabase. Revisá tu conexión.";
  }
  return mensaje;
}

export async function obtenerSesion(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export async function iniciarSesion(email: string, password: string): Promise<void> {
  if (!supabase) throw new Error("Supabase no está configurado.");
  const correo = email.trim();
  if (!correo || !password) throw new Error("Completá el email y la contraseña.");
  const { data, error } = await supabase.auth.signInWithPassword({ email: correo, password });
  if (error) throw new Error(traducirErrorAuth(error.message));
  // Desde ahora la app usa la base local de esta cuenta (ver lib/usuarioLocal.ts).
  fijarUsuarioActivo(data.user?.id ?? null);
}

export async function cerrarSesion(): Promise<void> {
  await supabase?.auth.signOut();
  // Sin sesión se vuelve a la base sin dueño: los datos de la cuenta quedan en su base.
  fijarUsuarioActivo(null);
}

/** Avisa cuando se inicia o se cierra la sesión. Devuelve la función para dejar de escuchar. */
export function alCambiarSesion(callback: (sesion: Session | null) => void): () => void {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((_evento, sesion) => callback(sesion));
  return () => data.subscription.unsubscribe();
}
