import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { fijarUsuarioActivo } from "./usuarioLocal";
import { desactivarPush } from "./push";
import { VERSION_LEGAL } from "./legal";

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
  if (/already registered|already been registered/i.test(mensaje)) {
    return "Ese email ya tiene una cuenta. Iniciá sesión o recuperá tu contraseña.";
  }
  if (/different from the old password/i.test(mensaje)) {
    return "La contraseña nueva tiene que ser distinta de la anterior.";
  }
  if (/password should be|weak password/i.test(mensaje)) {
    return "La contraseña es muy débil: usá al menos 8 caracteres.";
  }
  if (/signups? not allowed|signup is disabled/i.test(mensaje)) {
    return "El registro de cuentas nuevas no está habilitado por ahora.";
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
  // Este dispositivo deja de recibir los avisos push de la cuenta que se va.
  try {
    await desactivarPush();
  } catch {
    /* sin conexión o sin permiso: igual se cierra la sesión */
  }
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

export const LARGO_MINIMO_PASSWORD = 8;
const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** URL de la pantalla /acceso de esta misma app, adonde vuelven los enlaces de los correos. */
function urlDeAcceso(): string {
  return `${window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ""}/acceso/`;
}

function validarCredenciales(email: string, password?: string): string {
  const correo = email.trim();
  if (!EMAIL_VALIDO.test(correo)) throw new Error("Escribí un email válido.");
  if (password !== undefined && password.length < LARGO_MINIMO_PASSWORD) {
    throw new Error(`La contraseña tiene que tener al menos ${LARGO_MINIMO_PASSWORD} caracteres.`);
  }
  return correo;
}

/**
 * Crea una cuenta. Devuelve "confirmar" si hay que abrir el enlace que llega
 * por correo, o "listo" si la nube no pide confirmación y ya quedó la sesión abierta.
 */
export async function registrarse(email: string, password: string): Promise<"confirmar" | "listo"> {
  if (!supabase) throw new Error("Supabase no está configurado.");
  const correo = validarCredenciales(email, password);
  const { data, error } = await supabase.auth.signUp({
    email: correo,
    password,
    options: {
      emailRedirectTo: urlDeAcceso(),
      // Constancia de qué versión de los términos y la privacidad aceptó, y cuándo.
      data: { acepto_legal: VERSION_LEGAL, acepto_en: new Date().toISOString() },
    },
  });
  if (error) throw new Error(traducirErrorAuth(error.message));
  if (data.session && data.user) {
    fijarUsuarioActivo(data.user.id);
    return "listo";
  }
  return "confirmar";
}

/** Manda el correo para elegir una contraseña nueva. Responde igual exista o no la cuenta. */
export async function pedirRecuperacion(email: string): Promise<void> {
  if (!supabase) throw new Error("Supabase no está configurado.");
  const correo = validarCredenciales(email);
  const { error } = await supabase.auth.resetPasswordForEmail(correo, { redirectTo: urlDeAcceso() });
  if (error) throw new Error(traducirErrorAuth(error.message));
}

export async function cambiarContrasena(nueva: string): Promise<void> {
  if (!supabase) throw new Error("Supabase no está configurado.");
  if (nueva.length < LARGO_MINIMO_PASSWORD) {
    throw new Error(`La contraseña tiene que tener al menos ${LARGO_MINIMO_PASSWORD} caracteres.`);
  }
  const { error } = await supabase.auth.updateUser({ password: nueva });
  if (error) throw new Error(traducirErrorAuth(error.message));
}

export interface EnlaceDeAcceso {
  tipo: "recuperacion" | "confirmacion" | "error" | "ninguno";
  accessToken?: string;
  refreshToken?: string;
  mensaje?: string;
}

/** Lee lo que Supabase deja en el # de la URL al volver de un enlace de correo. */
export function leerEnlaceDeAcceso(hash: string): EnlaceDeAcceso {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  if (p.get("error") || p.get("error_description")) {
    const detalle = p.get("error_description") ?? "";
    return {
      tipo: "error",
      mensaje: /expired|invalid/i.test(detalle)
        ? "El enlace venció o ya se usó. Pedí uno nuevo."
        : "No se pudo abrir el enlace. Pedí uno nuevo.",
    };
  }
  const accessToken = p.get("access_token");
  const refreshToken = p.get("refresh_token");
  if (!accessToken || !refreshToken) return { tipo: "ninguno" };
  return {
    tipo: p.get("type") === "recovery" ? "recuperacion" : "confirmacion",
    accessToken,
    refreshToken,
  };
}

/** Abre la sesión que trae el enlace del correo y deja a la app usando la base de esa cuenta. */
export async function abrirSesionDeEnlace(enlace: EnlaceDeAcceso): Promise<void> {
  if (!supabase || !enlace.accessToken || !enlace.refreshToken) throw new Error("Enlace inválido.");
  const { data, error } = await supabase.auth.setSession({
    access_token: enlace.accessToken,
    refresh_token: enlace.refreshToken,
  });
  if (error) throw new Error(traducirErrorAuth(error.message));
  fijarUsuarioActivo(data.user?.id ?? null);
}
