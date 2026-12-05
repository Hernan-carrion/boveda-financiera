import Dexie, { type EntityTable } from "dexie";
import { exportarJSON, importarJSON, type BackupBoveda } from "./backup";
import { getConfig, setConfig } from "./config";

/**
 * Respaldo automático: una copia por día de toda la base, guardada en OTRA base
 * de IndexedDB (no entra en la sync ni en los exports), y se conservan las
 * últimas `MAX_RESPALDOS`. Protege de un borrado o importación equivocada; no
 * de perder el dispositivo (para eso están el export a archivo y la nube).
 */

export const MAX_RESPALDOS = 7;
export const CLAVE_BACKUP_AUTO = "backup_auto";

interface Respaldo {
  /** "yyyy-MM-dd", también la clave: una copia por día. */
  dia: string;
  creado: string;
  backup: BackupBoveda;
}

const respaldosDB = new Dexie("HuellaRespaldosDB") as Dexie & {
  respaldos: EntityTable<Respaldo, "dia">;
};
respaldosDB.version(1).stores({ respaldos: "dia" });

export interface ResumenRespaldo {
  dia: string;
  creado: string;
  movimientos: number;
}

const diaDe = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export async function respaldoAutomaticoActivo(): Promise<boolean> {
  return (await getConfig(CLAVE_BACKUP_AUTO)) !== "0";
}

export async function activarRespaldoAutomatico(activo: boolean): Promise<void> {
  await setConfig(CLAVE_BACKUP_AUTO, activo ? "1" : "0");
}

/** Hace la copia de hoy si está activado y todavía no se hizo. Devuelve si la hizo. */
export async function respaldarSiCorresponde(ahora: Date = new Date()): Promise<boolean> {
  if (!(await respaldoAutomaticoActivo())) return false;
  const dia = diaDe(ahora);
  if (await respaldosDB.respaldos.get(dia)) return false;
  const backup = await exportarJSON();
  // Una base vacía no vale la pena guardarla (y desplazaría copias buenas).
  if ((backup.data.cuentas ?? []).length === 0) return false;
  await respaldosDB.respaldos.put({ dia, creado: ahora.toISOString(), backup });
  const dias = (await respaldosDB.respaldos.toCollection().primaryKeys()).map(String).sort();
  const sobran = dias.slice(0, Math.max(0, dias.length - MAX_RESPALDOS));
  if (sobran.length) await respaldosDB.respaldos.bulkDelete(sobran);
  return true;
}

/** Las copias guardadas, la más nueva primero. */
export async function listarRespaldos(): Promise<ResumenRespaldo[]> {
  const todos = await respaldosDB.respaldos.toArray();
  return todos
    .map((r) => ({ dia: r.dia, creado: r.creado, movimientos: (r.backup.data.transacciones ?? []).length }))
    .sort((a, b) => b.dia.localeCompare(a.dia));
}

/** Vuelve la base al estado de esa copia (reemplaza lo actual de cada tabla). */
export async function restaurarRespaldo(dia: string): Promise<void> {
  const r = await respaldosDB.respaldos.get(dia);
  if (!r) throw new Error("Esa copia ya no existe.");
  await importarJSON(r.backup);
}

export async function borrarRespaldosAutomaticos(): Promise<void> {
  await respaldosDB.respaldos.clear();
}
