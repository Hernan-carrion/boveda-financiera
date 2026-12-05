import { bovedaDB, type Moneda, type Transaccion } from "./db";
import { CATEGORIA_AJUSTE_SALDO } from "./categorizer";

/**
 * Arqueo de cuentas: cuando el saldo real (el que ves en Mercado Pago, en la
 * billetera) no coincide con el de la app, la diferencia se anota como un
 * movimiento con fecha en vez de pisar el número. Así el saldo de los días
 * anteriores sigue siendo consistente y queda a la vista cuánto se gastó (o
 * entró) sin registrar.
 */

export interface ResultadoAjuste {
  moneda: Moneda;
  /** Saldo real − saldo que tenía la app. Negativo = faltaba registrar plata que salió. */
  diferencia: number;
}

const aCentavos = (n: number) => Math.round(n * 100) / 100;

export async function ajustarSaldoCuenta(
  cuenta_id: number,
  saldoReal: number,
): Promise<ResultadoAjuste> {
  if (!Number.isFinite(saldoReal)) throw new Error("Ingresá un saldo válido.");

  return bovedaDB.transaction("rw", bovedaDB.cuentas, bovedaDB.transacciones, async () => {
    const cuenta = await bovedaDB.cuentas.get(cuenta_id);
    if (!cuenta || cuenta.id == null) throw new Error("La cuenta ya no existe.");

    const diferencia = aCentavos(saldoReal - (cuenta.saldo || 0));
    if (diferencia === 0) return { moneda: cuenta.moneda, diferencia: 0 };

    await bovedaDB.cuentas.update(cuenta.id, { saldo: aCentavos(saldoReal) });
    await bovedaDB.transacciones.add({
      cuenta_id: cuenta.id,
      tipo: diferencia < 0 ? "egreso" : "ingreso",
      monto: Math.abs(diferencia),
      moneda: cuenta.moneda,
      categoria: CATEGORIA_AJUSTE_SALDO,
      descripcion:
        diferencia < 0
          ? "Ajuste de saldo: gasto sin registrar"
          : "Ajuste de saldo: ingreso sin registrar",
      fecha: new Date().toISOString(),
    });
    return { moneda: cuenta.moneda, diferencia };
  });
}

export interface AjustesDelMes {
  /** Plata que salió sin que se registrara (positivo). */
  gastosSinRegistrar: number;
  /** Plata que entró sin que se registrara. */
  ingresosSinRegistrar: number;
  cantidad: number;
}

/** Cuánto se ajustó en pesos en el mes `periodo` ("yyyy-MM", hora local). */
export function ajustesDelMes(transacciones: Transaccion[], periodo: string): AjustesDelMes {
  const out: AjustesDelMes = { gastosSinRegistrar: 0, ingresosSinRegistrar: 0, cantidad: 0 };
  for (const t of transacciones) {
    if (t.eliminado || t.categoria !== CATEGORIA_AJUSTE_SALDO || t.moneda !== "ARS") continue;
    const d = new Date(t.fecha);
    if (Number.isNaN(d.getTime())) continue;
    const p = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (p !== periodo) continue;
    out.cantidad += 1;
    if (t.tipo === "egreso") out.gastosSinRegistrar += t.monto;
    else if (t.tipo === "ingreso") out.ingresosSinRegistrar += t.monto;
  }
  return out;
}

/**
 * Qué saldo tiene que tener una cuenta para que el saldo estimado de hoy (el
 * del calendario: lo que hay + lo previsto que falta hasta hoy) sea `objetivo`.
 * El estimado se mueve peso a peso con el saldo de la cuenta.
 */
export function saldoCuentaParaEstimado(
  saldoCuenta: number,
  estimadoHoy: number,
  objetivo: number,
): number {
  return aCentavos(saldoCuenta + (objetivo - estimadoHoy));
}
