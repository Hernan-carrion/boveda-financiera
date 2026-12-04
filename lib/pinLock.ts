/**
 * Bloqueo de la app con PIN. Es un bloqueo de pantalla: tapa la app para que
 * nadie que agarre el teléfono vea la plata, pero los datos siguen guardados
 * sin cifrar en el dispositivo (IndexedDB). El PIN vive sólo en este
 * dispositivo (localStorage, no se sincroniza), guardado como hash con sal.
 */

const CLAVE = "huella_pin";
const ITERACIONES = 120_000;

export const PIN_MIN = 4; // el regex de pinValido tiene que coincidir
export const PIN_MAX = 8;
/** Intentos fallidos seguidos antes de empezar a hacer esperar. */
export const INTENTOS_LIBRES = 5;
/** Minutos en segundo plano antes de volver a pedir el PIN. */
export const MINUTOS_AUTOBLOQUEO = 1;

interface PinGuardado {
  sal: string;
  hash: string;
  iteraciones: number;
}

const storage = (): Storage | null =>
  typeof window === "undefined" ? null : window.localStorage;

const aHex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

const deHex = (hex: string): Uint8Array => {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
};

async function derivar(pin: string, sal: Uint8Array, iteraciones: number): Promise<string> {
  const base = await globalThis.crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: sal as BufferSource, iterations: iteraciones },
    base,
    256,
  );
  return aHex(new Uint8Array(bits));
}

export function pinValido(pin: string): boolean {
  return /^[0-9]{4,8}$/.test(pin);
}

function leer(): PinGuardado | null {
  const crudo = storage()?.getItem(CLAVE);
  if (!crudo) return null;
  try {
    const p = JSON.parse(crudo) as Partial<PinGuardado>;
    if (typeof p.sal === "string" && typeof p.hash === "string" && typeof p.iteraciones === "number") {
      return p as PinGuardado;
    }
  } catch {
    /* dañado: se trata como sin PIN */
  }
  return null;
}

export function hayPin(): boolean {
  return leer() != null;
}

export async function establecerPin(pin: string): Promise<void> {
  if (!pinValido(pin)) throw new Error(`El PIN tiene que tener entre ${PIN_MIN} y ${PIN_MAX} números.`);
  const sal = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const guardado: PinGuardado = { sal: aHex(sal), hash: await derivar(pin, sal, ITERACIONES), iteraciones: ITERACIONES };
  storage()?.setItem(CLAVE, JSON.stringify(guardado));
}

export async function verificarPin(pin: string): Promise<boolean> {
  const g = leer();
  if (!g || !pinValido(pin)) return false;
  const hash = await derivar(pin, deHex(g.sal), g.iteraciones);
  // Comparación sin cortocircuito.
  let dif = hash.length ^ g.hash.length;
  for (let i = 0; i < hash.length; i++) dif |= hash.charCodeAt(i) ^ (g.hash.charCodeAt(i) || 0);
  return dif === 0;
}

export function quitarPin(): void {
  storage()?.removeItem(CLAVE);
}

/**
 * Segundos a esperar antes de dejar probar otro PIN: libres los primeros
 * intentos, después 30 s que se duplican con cada fallo (tope 15 min).
 */
export function esperaPorFallos(fallos: number): number {
  if (fallos < INTENTOS_LIBRES) return 0;
  return Math.min(30 * 2 ** (fallos - INTENTOS_LIBRES), 900);
}

/** ¿Hay que volver a pedir el PIN? `ocultoDesde` es cuando la app pasó a segundo plano (ms). */
export function debeBloquear(ocultoDesde: number | null, ahora: number, minutos = MINUTOS_AUTOBLOQUEO): boolean {
  if (ocultoDesde == null) return false;
  return ahora - ocultoDesde >= minutos * 60_000;
}

const CLAVE_FALLOS = "huella_pin_fallos";

interface Fallos {
  cantidad: number;
  ultimo: number;
}

function leerFallos(): Fallos {
  try {
    const f = JSON.parse(storage()?.getItem(CLAVE_FALLOS) ?? "null") as Partial<Fallos> | null;
    if (f && Number.isFinite(f.cantidad) && Number.isFinite(f.ultimo)) return f as Fallos;
  } catch {
    /* dañado: se empieza de cero */
  }
  return { cantidad: 0, ultimo: 0 };
}

/** Anota un PIN equivocado. Se guarda en el dispositivo: recargar la página no reinicia la espera. */
export function registrarFallo(ahora: number): void {
  const f = leerFallos();
  storage()?.setItem(CLAVE_FALLOS, JSON.stringify({ cantidad: f.cantidad + 1, ultimo: ahora }));
}

export function limpiarFallos(): void {
  storage()?.removeItem(CLAVE_FALLOS);
}

/** Segundos que faltan para poder probar otro PIN (0 = ya se puede). */
export function esperaRestante(ahora: number): number {
  const f = leerFallos();
  const total = esperaPorFallos(f.cantidad);
  return Math.max(0, Math.ceil(total - (ahora - f.ultimo) / 1000));
}
