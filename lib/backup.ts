import { bovedaDB } from "./db";
import { olvidarSaldosBase } from "./syncService";

/**
 * Respaldo en JSON de toda la base local.
 *
 * Recorre `bovedaDB.tables` en vez de una lista escrita a mano: así una tabla
 * nueva entra al respaldo sola (antes `previsiones` quedó afuera y una copia
 * restaurada las perdía). Un test comprueba que no falte ninguna.
 */

const APP = "boveda-financiera";

export interface BackupBoveda {
  __app: typeof APP;
  version: number;
  exportadoEn: string;
  data: Record<string, unknown[]>;
}

export async function exportarJSON(): Promise<BackupBoveda> {
  const data: Record<string, unknown[]> = {};
  for (const tabla of bovedaDB.tables) data[tabla.name] = await tabla.toArray();
  return {
    __app: APP,
    version: bovedaDB.verno,
    exportadoEn: new Date().toISOString(),
    data,
  };
}

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Comprueba el archivo ANTES de tocar nada y devuelve las tablas a restaurar.
 * Las tablas que la app no conoce se ignoran (copias de otra versión) y las
 * que el archivo no trae se dejan como están.
 */
function tablasARestaurar(backup: unknown): Map<string, unknown[]> {
  if (!esObjeto(backup) || backup.__app !== APP || !esObjeto(backup.data)) {
    throw new Error("El archivo no es un backup válido de Huella.");
  }
  const conocidas = new Set(bovedaDB.tables.map((t) => t.name));
  const out = new Map<string, unknown[]>();
  for (const [nombre, filas] of Object.entries(backup.data)) {
    if (!conocidas.has(nombre)) continue;
    if (!Array.isArray(filas) || !filas.every(esObjeto)) {
      throw new Error(`La tabla "${nombre}" del backup está dañada.`);
    }
    out.set(nombre, filas);
  }
  if (!out.has("cuentas")) throw new Error("El backup no trae las cuentas: no parece completo.");
  return out;
}

/**
 * Restaura el respaldo: reemplaza el contenido de cada tabla que trae el
 * archivo, todo en una sola transacción (si algo falla no queda nada a medias).
 * Las filas conservan su `last_updated`, así que con la sync activada lo más
 * nuevo de la nube vuelve a bajarse solo.
 */
export async function importarJSON(backup: unknown): Promise<void> {
  const tablas = tablasARestaurar(backup);
  const afectadas = [...tablas.keys()].map((n) => bovedaDB.table(n));

  await bovedaDB.transaction("rw", afectadas, async () => {
    for (const tabla of afectadas) {
      await tabla.clear();
      await tabla.bulkAdd(tablas.get(tabla.name) as never[]);
    }
  });

  // Los saldos del respaldo pueden ser más viejos que los de la nube: sin esto
  // la sync los trataría como un movimiento propio y lo sumaría encima.
  olvidarSaldosBase();
}
