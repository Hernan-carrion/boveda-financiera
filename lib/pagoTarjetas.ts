import { bovedaDB, type Moneda } from "./db";
import {
  descuentoMensualPorMoneda,
  previewPagoTarjeta,
  suscripcionesDescontables,
} from "./reintegroTarjeta";

const redondear = (n: number) => Math.round(n * 100) / 100;

export interface ResultadoPagoTarjetas {
  bruto: number;
  descuento: number;
  /** Lo que salió de la cuenta (un solo egreso). */
  neto: number;
}

/**
 * Paga de una vez todos los resúmenes pendientes del período (Naranja, Master,
 * Data…) con UN solo egreso: la suma de las tarjetas menos las suscripciones
 * que se descuentan de la tarjeta. Esas suscripciones no se tocan: se siguen
 * cobrando aparte, en su fecha. Cada tarjeta queda saldada por su monto
 * completo y el detalle de cuánto fue de cada una queda en la descripción del
 * movimiento.
 */
export async function pagarTarjetasDelPeriodo(
  periodo: string,
  moneda: Moneda,
  cuenta_id: number,
): Promise<ResultadoPagoTarjetas> {
  return bovedaDB.transaction(
    "rw",
    bovedaDB.tarjetas,
    bovedaDB.deudas_tarjetas,
    bovedaDB.suscripciones,
    bovedaDB.cuentas,
    bovedaDB.transacciones,
    async () => {
      const cuenta = await bovedaDB.cuentas.get(cuenta_id);
      if (!cuenta || cuenta.id == null) throw new Error("Cuenta inexistente.");
      if (cuenta.moneda !== moneda) {
        throw new Error(`Los resúmenes son en ${moneda}: elegí una cuenta en ${moneda}.`);
      }

      const tarjetas = await bovedaDB.tarjetas.toArray();
      const deudas = (await bovedaDB.deudas_tarjetas.toArray()).filter((d) => d.periodo === periodo);
      const suscripciones = await bovedaDB.suscripciones.toArray();
      const fila = previewPagoTarjeta(
        deudas,
        tarjetas,
        descuentoMensualPorMoneda(suscripcionesDescontables(suscripciones)),
      ).find((f) => f.periodo === periodo && f.moneda === moneda);
      if (!fila) throw new Error("No hay resúmenes pendientes de pago en ese período.");
      if (fila.neto <= 0) {
        throw new Error("Las suscripciones descontadas cubren todo el resumen: no hay nada que transferir.");
      }

      const idsTarjeta = new Set(fila.detalle.map((d) => d.tarjeta_id));
      for (const d of deudas) {
        if (d.id == null || !idsTarjeta.has(d.tarjeta_id)) continue;
        await bovedaDB.deudas_tarjetas.update(d.id, {
          monto_pagado: d.monto_total,
          estado: "pagada",
        });
      }

      const partes = fila.detalle.map((d) => `${d.nombre} ${d.monto}`).join(" + ");
      const resta = fila.descuento > 0 ? ` − suscripciones ${fila.descuento}` : "";
      await bovedaDB.cuentas.update(cuenta.id, { saldo: redondear(cuenta.saldo - fila.neto) });
      await bovedaDB.transacciones.add({
        cuenta_id: cuenta.id,
        tipo: "egreso",
        monto: fila.neto,
        moneda,
        categoria: "Tarjetas",
        descripcion: `Pago tarjetas ${periodo}: ${partes}${resta} = ${fila.neto}`,
        fecha: new Date().toISOString(),
      });
      return { bruto: fila.bruto, descuento: fila.descuento, neto: fila.neto };
    },
  );
}
