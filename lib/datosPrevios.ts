import Dexie from "dexie";
import { bovedaDB } from "./db";
import { NOMBRE_BASE_ORIGINAL, nombreBaseActual } from "./usuarioLocal";

/**
 * Datos que había en el dispositivo ANTES de que la app tuviera cuentas: viven
 * en la base original ("BovedaFinancieraDB"). El primer usuario que inicia
 * sesión puede traerlos a su cuenta. Al traerlos se MUEVEN (se copian y recién
 * después se borra la base vieja), para que no queden a la vista de otro
 * usuario que use el mismo dispositivo.
 */

export interface ResumenDatosPrevios {
  filas: number;
  tablas: string[];
}

async function abrirSinEsquema(nombre: string): Promise<Dexie> {
  const origen = new Dexie(nombre);
  await origen.open();
  return origen;
}

/** Las 3 cuentas y la cotización que siembra la app al crearse no cuentan como datos. */
const FILAS_DE_SIEMBRA = 4;

/** Qué hay en la base `nombre`, o null si no existe o sólo tiene lo sembrado. */
export async function resumirDatos(nombre: string): Promise<ResumenDatosPrevios | null> {
  if (!(await Dexie.exists(nombre))) return null;
  const origen = await abrirSinEsquema(nombre);
  try {
    let filas = 0;
    let saldoMovido = false;
    const tablas: string[] = [];
    for (const tabla of origen.tables) {
      const n = await tabla.count();
      filas += n;
      if (n > 0) tablas.push(tabla.name);
      if (tabla.name === "cuentas") {
        saldoMovido = (await tabla.toArray()).some((c) => Number((c as { saldo?: number }).saldo ?? 0) !== 0);
      }
    }
    return filas > FILAS_DE_SIEMBRA || saldoMovido ? { filas, tablas } : null;
  } finally {
    origen.close();
  }
}

/** Datos previos del dispositivo que se le pueden ofrecer al usuario activo. */
export async function datosPreviosDelDispositivo(): Promise<ResumenDatosPrevios | null> {
  if (nombreBaseActual() === NOMBRE_BASE_ORIGINAL) return null;
  return resumirDatos(NOMBRE_BASE_ORIGINAL);
}

type FilaConId = { id: number; last_updated?: string | null };

/** Sello de las filas que siembra la app y de las que nunca llevaron fecha. */
const SELLO_VIEJO = "1970-01-01T00:00:00.000Z";

/**
 * De las filas previas, las que hay que copiar: todas, salvo las que la cuenta
 * ya tiene con una fecha MÁS NUEVA (por ejemplo, lo que bajó de la nube).
 */
async function filasQueGanan(tabla: string, filas: FilaConId[]): Promise<FilaConId[]> {
  const existentes = (await bovedaDB.table(tabla).bulkGet(filas.map((f) => f.id))) as (FilaConId | undefined)[];
  return filas.filter((fila, i) => {
    const actual = existentes[i];
    return !actual || !((actual.last_updated ?? "") > (fila.last_updated || SELLO_VIEJO));
  });
}

/**
 * Copia todas las tablas de la base `nombre` a la base activa y, sólo si la
 * copia quedó completa, borra la de origen. Si algo falla no se borra nada.
 */
export async function moverDatosDe(nombre: string): Promise<number> {
  if (nombre === bovedaDB.name) throw new Error("El origen y el destino son la misma base.");
  const origen = await abrirSinEsquema(nombre);
  let copiadas = 0;
  try {
    const tablas = origen.tables.filter((t) => bovedaDB.tables.some((d) => d.name === t.name));
    const filasPorTabla = new Map<string, unknown[]>();
    for (const t of tablas) filasPorTabla.set(t.name, await t.toArray());

    await bovedaDB.transaction(
      "rw",
      tablas.map((t) => bovedaDB.table(t.name)),
      async () => {
        for (const [tabla, filas] of filasPorTabla) {
          const aCopiar = await filasQueGanan(tabla, filas as FilaConId[]);
          await bovedaDB.table(tabla).bulkPut(aCopiar);
          copiadas += aCopiar.length;
        }
      },
    );

    for (const [tabla, filas] of filasPorTabla) {
      if ((await bovedaDB.table(tabla).count()) < filas.length) {
        throw new Error(`La copia de "${tabla}" quedó incompleta; no se borró nada.`);
      }
    }
  } finally {
    origen.close();
  }
  await Dexie.delete(nombre);
  return copiadas;
}

export function moverDatosPrevios(): Promise<number> {
  return moverDatosDe(NOMBRE_BASE_ORIGINAL);
}
