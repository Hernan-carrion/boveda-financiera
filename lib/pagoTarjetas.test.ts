import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { bovedaDB } from "./db";
import { pagarTarjetasDelPeriodo } from "./pagoTarjetas";

beforeEach(async () => {
  await bovedaDB.delete();
  await bovedaDB.open();
});

async function escenario() {
  const mp = (await bovedaDB.cuentas.add({ nombre: "Mercado Pago", tipo: "digital", moneda: "ARS", saldo: 200000 })) as number;
  const usd = (await bovedaDB.cuentas.add({ nombre: "Dólares", tipo: "efectivo", moneda: "USD", saldo: 500 })) as number;
  const nar = (await bovedaDB.tarjetas.add({ nombre: "Naranja", dia_cierre: 1, dia_vencimiento: 10, limite: 0, moneda: "ARS" })) as number;
  const mas = (await bovedaDB.tarjetas.add({ nombre: "Master", dia_cierre: 1, dia_vencimiento: 5, limite: 0, moneda: "ARS" })) as number;
  await bovedaDB.deudas_tarjetas.bulkAdd([
    { tarjeta_id: nar, periodo: "2026-12", monto_total: 50000, monto_pagado: 0, estado: "pendiente" },
    { tarjeta_id: mas, periodo: "2026-12", monto_total: 30000, monto_pagado: 0, estado: "pendiente" },
  ]);
  await bovedaDB.suscripciones.bulkAdd([
    { descripcion: "Netflix", monto: 6000, moneda: "ARS", categoria: "Ocio", cuenta_id: mp, dia_cobro: 15, activa: true, descuenta_de_tarjeta: true },
    { descripcion: "Gym", monto: 9000, moneda: "ARS", categoria: "Salud", cuenta_id: mp, dia_cobro: 20, activa: true },
  ]);
  return { mp, usd };
}

describe("pagarTarjetasDelPeriodo", () => {
  test("un solo egreso por el total neto y todas las tarjetas quedan pagadas", async () => {
    const { mp } = await escenario();
    const r = await pagarTarjetasDelPeriodo("2026-12", "ARS", mp);
    assert.deepEqual(r, { bruto: 80000, descuento: 6000, neto: 74000 });

    const egresos = await bovedaDB.transacciones.where("categoria").equals("Tarjetas").toArray();
    assert.equal(egresos.length, 1);
    assert.equal(egresos[0].monto, 74000);
    assert.match(egresos[0].descripcion, /Master 30000 \+ Naranja 50000 − suscripciones 6000 = 74000/);
    assert.equal((await bovedaDB.cuentas.get(mp))?.saldo, 126000);
    assert.ok((await bovedaDB.deudas_tarjetas.toArray()).every((d) => d.estado === "pagada" && d.monto_pagado === d.monto_total));
  });

  test("no toca las suscripciones: se siguen cobrando aparte", async () => {
    const { mp } = await escenario();
    await pagarTarjetasDelPeriodo("2026-12", "ARS", mp);
    const subs = await bovedaDB.suscripciones.toArray();
    assert.equal(subs.length, 2);
    assert.ok(subs.every((s) => s.activa && s.ultimo_cobro_periodo === undefined));
  });

  test("pagar dos veces el mismo período falla y no vuelve a descontar", async () => {
    const { mp } = await escenario();
    await pagarTarjetasDelPeriodo("2026-12", "ARS", mp);
    await assert.rejects(pagarTarjetasDelPeriodo("2026-12", "ARS", mp), /No hay resúmenes pendientes/);
    assert.equal((await bovedaDB.cuentas.get(mp))?.saldo, 126000);
  });

  test("rechaza una cuenta de otra moneda sin tocar nada", async () => {
    const { usd } = await escenario();
    await assert.rejects(pagarTarjetasDelPeriodo("2026-12", "ARS", usd), /elegí una cuenta en ARS/);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });

  test("si las suscripciones cubren todo el resumen no registra pago", async () => {
    const { mp } = await escenario();
    await bovedaDB.deudas_tarjetas.clear();
    const t = (await bovedaDB.tarjetas.toArray())[0];
    await bovedaDB.deudas_tarjetas.add({ tarjeta_id: t.id as number, periodo: "2026-12", monto_total: 5000, monto_pagado: 0, estado: "pendiente" });
    await assert.rejects(pagarTarjetasDelPeriodo("2026-12", "ARS", mp), /no hay nada que transferir/);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });
});
