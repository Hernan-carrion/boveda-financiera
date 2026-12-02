/**
 * Reglas puras para reconciliar la base local (Dexie) con la nube (Supabase).
 * Sin imports ni acceso a red/IndexedDB, así se pueden probar en aislado
 * (`npm test`).
 *
 * Contexto: antes cada push subía TODAS las filas locales y cada pull pisaba
 * TODAS las filas locales. Un dispositivo desactualizado (ej: el celu que
 * estuvo en segundo plano) sobrescribía en la nube lo que otro dispositivo
 * había cargado después — así se perdió un cobro de sueldo en el saldo de
 * Mercado Pago. Ahora se compara fila por fila con `last_updated` y los
 * saldos se concilian por diferencia en vez de pisarse.
 */

export interface FilaSync {
  id?: number;
  last_updated?: string | null;
  [campo: string]: unknown;
}

/** `a` es estrictamente más nueva que `b`. Un timestamp ausente cuenta como el más viejo. */
export function esMasNueva(a?: string | null, b?: string | null): boolean {
  return (a ?? "") > (b ?? "");
}

/** Igualdad de contenido insensible al orden de las claves (para desempatar). */
export function filasIguales(a: FilaSync, b: FilaSync): boolean {
  const normalizar = (f: FilaSync) =>
    JSON.stringify(
      Object.keys(f)
        .filter((k) => f[k] !== undefined && f[k] !== null)
        .sort()
        .map((k) => [k, f[k]]),
    );
  return normalizar(a) === normalizar(b);
}

/**
 * Qué filas de la nube hay que aplicar localmente. Se aplica si la fila no
 * existe acá, si la de la nube es más nueva, o si hay empate de timestamp pero
 * el contenido difiere (una edición local siempre tiene un timestamp más
 * nuevo, así que un empate con contenido distinto es una escritura vieja sin
 * sellar: manda la nube, como siempre pasó).
 */
export function filasAPullear(
  locales: Map<number, FilaSync>,
  nube: FilaSync[],
  forzar = false,
): FilaSync[] {
  return nube.filter((n) => {
    if (n.id == null) return false;
    if (forzar) return true;
    const local = locales.get(n.id);
    if (!local) return true;
    if (esMasNueva(n.last_updated, local.last_updated)) return true;
    if (esMasNueva(local.last_updated, n.last_updated)) return false;
    return !filasIguales(local, n);
  });
}

/**
 * Qué filas locales hay que subir: las que no están en la nube o las que son
 * estrictamente más nuevas que la versión de la nube. Una fila vieja no pisa
 * a una más nueva.
 */
export function filasAPushear(
  locales: FilaSync[],
  nube: Map<number, string | null | undefined>,
): FilaSync[] {
  return locales.filter((l) => {
    if (l.id == null) return false;
    if (!nube.has(l.id)) return true;
    return esMasNueva(l.last_updated, nube.get(l.id));
  });
}

const redondear = (n: number) => Math.round(n * 100) / 100;

export type AccionSaldo =
  /** Local y nube coinciden. */
  | "nada"
  /** Sólo cambió la nube: tomar el saldo de la nube. */
  | "bajar"
  /** Sólo cambió acá: subir el saldo local. */
  | "subir"
  /** Cambiaron los dos desde el último punto en común: se suman las diferencias. */
  | "ambos"
  /** No hay punto en común conocido: decidir por timestamp. */
  | "fecha";

/**
 * Concilia el saldo de una cuenta. `base` es el saldo que ambos lados tenían
 * la última vez que estuvieron de acuerdo. Si los dos lados lo movieron
 * (ej: un dispositivo cargó un sueldo y otro, desactualizado, editó un
 * gasto), el resultado es el saldo de la nube más lo que cambió acá — así
 * ninguno de los dos movimientos se pierde.
 */
export function resolverSaldo(
  local: number,
  nube: number,
  base: number | undefined,
): { saldo: number; accion: AccionSaldo } {
  if (redondear(local) === redondear(nube)) return { saldo: local, accion: "nada" };
  if (base === undefined) return { saldo: local, accion: "fecha" };

  const cambioLocal = redondear(local) !== redondear(base);
  const cambioNube = redondear(nube) !== redondear(base);

  if (!cambioLocal && cambioNube) return { saldo: nube, accion: "bajar" };
  if (cambioLocal && !cambioNube) return { saldo: local, accion: "subir" };
  return { saldo: redondear(nube + (local - base)), accion: "ambos" };
}

/* ------------------------- Contadores (varios campos) ------------------------ */

/**
 * Estado de un resumen de tarjeta según lo pagado. Es el mismo cálculo que usa
 * `lib/actions.ts` al cargar compras y pagos; la sync lo necesita para
 * recalcularlo cuando concilia los montos de dos dispositivos.
 */
export function estadoDeuda(total: number, pagado: number): "pendiente" | "parcial" | "pagada" {
  if (pagado <= 0) return "pendiente";
  if (pagado >= total) return "pagada";
  return "parcial";
}

/**
 * Como `resolverSaldo`, pero para una fila con varios campos que se mueven por
 * diferencia (ej: `monto_total` y `monto_pagado` de un resumen de tarjeta).
 * Cada campo se concilia por separado contra su propio punto en común; la
 * acción de la fila es la que corresponde al conjunto:
 *  - "nada": ningún campo cambió.
 *  - "fecha": a algún campo le falta el punto en común → decide el timestamp.
 *  - "bajar"/"subir": sólo cambió la nube / sólo cambió este dispositivo.
 *  - "ambos": cambiaron los dos lados (aunque sea en campos distintos): se
 *    conservan las dos modificaciones campo por campo.
 */
export function conciliarContadores(
  local: FilaSync,
  remota: FilaSync,
  campos: string[],
  baseDe: (campo: string) => number | undefined,
): { valores: Record<string, number>; accion: AccionSaldo } {
  const valores: Record<string, number> = {};
  const acciones: AccionSaldo[] = [];
  for (const campo of campos) {
    const r = resolverSaldo(Number(local[campo] ?? 0), Number(remota[campo] ?? 0), baseDe(campo));
    valores[campo] = r.saldo;
    acciones.push(r.accion);
  }

  const cambian = acciones.filter((a) => a !== "nada");
  if (cambian.length === 0) return { valores, accion: "nada" };
  if (cambian.includes("fecha")) return { valores, accion: "fecha" };
  if (cambian.every((a) => a === "bajar")) return { valores, accion: "bajar" };
  if (cambian.every((a) => a === "subir")) return { valores, accion: "subir" };
  return { valores, accion: "ambos" };
}

/* ----------------------------- Claves naturales ----------------------------- */

export interface ResolucionClaves {
  /** Filas de la nube que sí hay que aplicar (sin choques ni duplicados). */
  aplicar: FilaSync[];
  /** Filas locales que pierden contra una de la nube con la misma clave natural. */
  borrarLocales: number[];
  /**
   * Filas locales que ganan pero tienen OTRO id que la de la nube para la misma
   * clave: adoptan el id de la nube (borrando el viejo) y la sync las sube encima.
   */
  reasignar: { desde: number; fila: FilaSync }[];
}

/**
 * Dos dispositivos pueden crear, sin conexión, la misma fila "natural" (el
 * mismo día trabajado, la misma marca de hábito, la misma clave de
 * configuración) con ids distintos. El índice único local las rechaza y la
 * nube (donde hay restricción única) rechaza la segunda: la fila quedaba
 * afuera para siempre. Esta regla unifica todo en UN id —el de la fila más
 * nueva de la nube— y deja que gane el contenido más nuevo:
 *  - la nube gana si su fila es igual o más nueva que la local (o si `forzar`);
 *  - si la local es estrictamente más nueva, adopta el id de la nube.
 * Si la propia nube tiene varias filas con la misma clave (sin restricción
 * única), todas se reducen a la más nueva (ante empate, la de menor id), así
 * todos los dispositivos convergen a la misma.
 */
export function resolverClavesUnicas(
  campos: string[],
  locales: Map<number, FilaSync>,
  nube: FilaSync[],
  aplicar: FilaSync[],
  forzar = false,
): ResolucionClaves {
  const clave = (f: FilaSync): string | null => {
    const partes = campos.map((c) => f[c]);
    return partes.some((p) => p === undefined || p === null) ? null : partes.map(String).join("\u0001");
  };

  const mejorNube = new Map<string, FilaSync>();
  for (const n of nube) {
    const k = n.id == null ? null : clave(n);
    if (k === null) continue;
    const actual = mejorNube.get(k);
    const gana =
      !actual ||
      esMasNueva(n.last_updated, actual.last_updated) ||
      ((n.last_updated ?? "") === (actual.last_updated ?? "") && (n.id as number) < (actual.id as number));
    if (gana) mejorNube.set(k, n);
  }

  const localPorClave = new Map<string, FilaSync>();
  for (const l of locales.values()) {
    const k = clave(l);
    if (k !== null) localPorClave.set(k, l);
  }

  // Sólo se aplican las que son LA mejor de su clave (o no tienen clave completa).
  const porAplicar = new Map<number, FilaSync>();
  for (const a of aplicar) {
    const k = clave(a);
    if (k === null || mejorNube.get(k)?.id === a.id) porAplicar.set(a.id as number, a);
  }

  const borrarLocales: number[] = [];
  const reasignar: { desde: number; fila: FilaSync }[] = [];

  for (const [k, mejor] of mejorNube) {
    const local = localPorClave.get(k);
    if (!local || local.id === mejor.id) continue;

    const gana = forzar || !esMasNueva(local.last_updated, mejor.last_updated);
    if (gana) {
      borrarLocales.push(local.id as number);
      porAplicar.set(mejor.id as number, mejor);
    } else {
      reasignar.push({ desde: local.id as number, fila: { ...local, id: mejor.id } });
      porAplicar.delete(mejor.id as number);
    }
  }

  return { aplicar: [...porAplicar.values()], borrarLocales, reasignar };
}
