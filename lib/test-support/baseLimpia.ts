/**
 * Base de datos limpia para los tests de acciones: IndexedDB en memoria
 * (fake-indexeddb), con las 3 cuentas que siembra la app al crearse.
 * `entorno` tiene que importarse ANTES que lib/db.ts.
 */
import "./entorno";
import { bovedaDB } from "../db";
import { vaciarLocalStorage } from "./entorno";

/** Ids fijos de las cuentas que siembra `populate`. */
export const EFECTIVO = 1;
export const MP = 2;
export const DOLARES = 3;

/** Borra todo y vuelve a abrir la base, que se vuelve a sembrar sola. */
export async function reiniciarBase(): Promise<void> {
  vaciarLocalStorage();
  await bovedaDB.delete();
  await bovedaDB.open();
}

export async function saldo(cuentaId: number): Promise<number | undefined> {
  return (await bovedaDB.cuentas.get(cuentaId))?.saldo;
}

export async function ponerSaldo(cuentaId: number, monto: number): Promise<void> {
  await bovedaDB.cuentas.update(cuentaId, { saldo: monto });
}

/** Suma de todos los saldos de una moneda: sirve para comprobar que ninguna acción crea ni pierde plata. */
export async function totalMoneda(moneda: "ARS" | "USD"): Promise<number> {
  const cuentas = await bovedaDB.cuentas.filter((c) => c.moneda === moneda).toArray();
  return cuentas.reduce((s, c) => s + c.saldo, 0);
}
