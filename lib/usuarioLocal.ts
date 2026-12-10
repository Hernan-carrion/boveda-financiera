/**
 * Datos locales por usuario.
 *
 * Cada cuenta tiene su propia base de IndexedDB en el dispositivo, así dos
 * personas que usan el mismo navegador no ven los datos del otro. Sin sesión
 * (o con la nube sin configurar) se usa la base de siempre, "BovedaFinancieraDB".
 *
 * El nombre de la base tiene que conocerse de forma SÍNCRONA cuando se carga
 * `lib/db.ts`, por eso el usuario activo se guarda en localStorage. Para
 * cambiar de usuario se fija el nuevo y se recarga la página (ver
 * `components/GuardiaUsuario.tsx`).
 */

export const NOMBRE_BASE_ORIGINAL = "BovedaFinancieraDB";
const CLAVE_USUARIO_ACTIVO = "huella_usuario_activo";
/** Usuario al que se le ofrece traer los datos que había antes de las cuentas. */
const CLAVE_DUENO_DATOS_PREVIOS = "huella_datos_previos_para";

function almacen(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Ids de usuario de Supabase son uuid: se descarta cualquier otra cosa. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function usuarioActivo(): string | null {
  const valor = almacen()?.getItem(CLAVE_USUARIO_ACTIVO) ?? null;
  return valor && UUID.test(valor) ? valor.toLowerCase() : null;
}

export function fijarUsuarioActivo(uid: string | null): void {
  const a = almacen();
  if (!a) return;
  if (uid && UUID.test(uid)) a.setItem(CLAVE_USUARIO_ACTIVO, uid.toLowerCase());
  else a.removeItem(CLAVE_USUARIO_ACTIVO);
}

export function nombreBaseDe(uid: string | null): string {
  return uid && UUID.test(uid) ? `${NOMBRE_BASE_ORIGINAL}_${uid.toLowerCase()}` : NOMBRE_BASE_ORIGINAL;
}

/** Nombre de la base que corresponde al usuario activo de este dispositivo. */
export function nombreBaseActual(): string {
  return nombreBaseDe(usuarioActivo());
}

/** Clave de localStorage propia del usuario activo (sin usuario queda igual). */
export function clavePorUsuario(base: string): string {
  const uid = usuarioActivo();
  return uid ? `${base}:${uid}` : base;
}

/**
 * Decide a quién se le ofrecen los datos previos: sólo al primer usuario que
 * inicia sesión en el dispositivo. Los siguientes no los ven.
 */
export function duenoDeDatosPrevios(uid: string): string {
  const a = almacen();
  const actual = a?.getItem(CLAVE_DUENO_DATOS_PREVIOS);
  if (actual) return actual;
  a?.setItem(CLAVE_DUENO_DATOS_PREVIOS, uid.toLowerCase());
  return uid.toLowerCase();
}

/** True si hay que cambiar de base: la sesión es de otro usuario que el activo. */
export function requiereCambioDeBase(uidSesion: string | null | undefined): boolean {
  if (!uidSesion) return false;
  return uidSesion.toLowerCase() !== usuarioActivo();
}

export interface SituacionDeAcceso {
  /** La app tiene la nube configurada (sin nube no hay cuentas). */
  nubeConfigurada: boolean;
  tieneSesion: boolean;
  /** Ya hubo un usuario con sesión en este dispositivo. */
  hayUsuarioPrevio: boolean;
  enLinea: boolean;
  /** Está en /acceso, la pantalla que recibe los enlaces de los correos. */
  enPantallaDeAcceso: boolean;
}

/**
 * La cuenta es obligatoria: sin sesión se muestra la pantalla de acceso en vez
 * de la app. Excepción: un dispositivo que ya tuvo un usuario y está sin
 * conexión puede tener la sesión vencida sin poder renovarla, y no hay que
 * dejar a nadie afuera de sus datos por no tener internet.
 */
export function debePedirCuenta(s: SituacionDeAcceso): boolean {
  if (!s.nubeConfigurada || s.tieneSesion || s.enPantallaDeAcceso) return false;
  if (!s.enLinea && s.hayUsuarioPrevio) return false;
  return true;
}
