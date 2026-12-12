/**
 * Datos de los textos legales. El responsable y el contacto se cargan como
 * variables del repositorio (NEXT_PUBLIC_RESPONSABLE y NEXT_PUBLIC_CONTACTO):
 * no van escritos en el código.
 */
export const VERSION_LEGAL = "2026-12-12";

export const RESPONSABLE = process.env.NEXT_PUBLIC_RESPONSABLE?.trim() || "el titular de la aplicación";

export const CONTACTO = process.env.NEXT_PUBLIC_CONTACTO?.trim() || "";

/** Las páginas legales se pueden leer sin tener cuenta. */
export function esPaginaPublica(ruta: string): boolean {
  return /\/(acceso|legal\/privacidad|legal\/terminos)\/?$/.test(ruta);
}
