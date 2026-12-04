import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { MP, ponerSaldo, reiniciarBase, saldo } from "./test-support/baseLimpia";
import { bovedaDB } from "./db";
import {
  borrarCompraTarjeta,
  editarCompraTarjeta,
  pagarDeudaTarjeta,
  registrarCompraTarjeta,
} from "./actions";

beforeEach(reiniciarBase);

const compra = (extra: Partial<Parameters<typeof registrarCompraTarjeta>[0]> = {}) =>
  registrarCompraTarjeta({
    tarjeta_id: 1,
    descripcion: "Heladera",
    monto_total: 900,
    cuotas_totales: 3,
    moneda: "ARS",
    periodo_inicio: "2026-11",
    ...extra,
  });

/** Lo que debe cada período de la tarjeta 1, como { "2026-11": 300, ... }. */
async function deudas(tarjetaId = 1): Promise<Record<string, number>> {
  const filas = await bovedaDB.deudas_tarjetas.where("tarjeta_id").equals(tarjetaId).toArray();
  return Object.fromEntries(filas.map((d) => [d.periodo, d.monto_total]));
}

describe("registrarCompraTarjeta", () => {
  test("una cuota va entera al período de inicio", async () => {
    await compra({ cuotas_totales: 1, monto_total: 1200 });
    assert.deepEqual(await deudas(), { "2026-11": 1200 });
  });

  test("varias cuotas se reparten en períodos consecutivos, incluidos los meses futuros", async () => {
    await compra({ monto_total: 1000 });
    assert.deepEqual(await deudas(), { "2026-11": 333.33, "2026-12": 333.33, "2027-01": 333.34 });
  });

  test("suma sobre un resumen que ya existe en vez de pisarlo", async () => {
    await compra({ cuotas_totales: 1, monto_total: 500 });
    await compra({ cuotas_totales: 1, monto_total: 250 });
    assert.deepEqual(await deudas(), { "2026-11": 750 });
    assert.equal(await bovedaDB.deudas_tarjetas.count(), 1);
  });

  test("las deudas nuevas arrancan pendientes y sin pagos", async () => {
    await compra({ cuotas_totales: 1 });
    const [d] = await bovedaDB.deudas_tarjetas.toArray();
    assert.deepEqual([d.estado, d.monto_pagado], ["pendiente", 0]);
  });

  test("una compra nueva sobre un período parcialmente pago lo deja parcial", async () => {
    await compra({ cuotas_totales: 1, monto_total: 1000 });
    const [d] = await bovedaDB.deudas_tarjetas.toArray();
    await ponerSaldo(MP, 5000);
    await pagarDeudaTarjeta(d.id!, MP, 1000);
    assert.equal((await bovedaDB.deudas_tarjetas.get(d.id!))?.estado, "pagada");
    await compra({ cuotas_totales: 1, monto_total: 500 });
    assert.equal((await bovedaDB.deudas_tarjetas.get(d.id!))?.estado, "parcial");
  });

  test("valida el monto y normaliza cuotas y descripción", async () => {
    await assert.rejects(compra({ monto_total: 0 }), /mayor a 0/);
    await assert.rejects(compra({ monto_total: -10 }), /mayor a 0/);
    assert.equal(await bovedaDB.compras_tarjeta.count(), 0);

    const id = Number(await compra({ cuotas_totales: 0, descripcion: "   " }));
    const c = await bovedaDB.compras_tarjeta.get(id);
    assert.deepEqual([c?.cuotas_totales, c?.descripcion], [1, "Compra"]);
  });

  test("la suma de lo repartido siempre es el total de la compra", async () => {
    await compra({ monto_total: 12345.67, cuotas_totales: 7 });
    const suma = Object.values(await deudas()).reduce((s, n) => s + Math.round(n * 100), 0);
    assert.equal(suma, 1234567);
  });
});

describe("editarCompraTarjeta", () => {
  const cambios = (extra = {}) => ({
    tarjeta_id: 1,
    descripcion: "Heladera",
    monto_total: 900,
    cuotas_totales: 3,
    moneda: "ARS" as const,
    periodo_inicio: "2026-11",
    ...extra,
  });

  test("cambiar el monto reparte de nuevo y el resumen queda consistente", async () => {
    const id = Number(await compra());
    await editarCompraTarjeta(id, cambios({ monto_total: 1500 }));
    assert.deepEqual(await deudas(), { "2026-11": 500, "2026-12": 500, "2027-01": 500 });
  });

  test("cambiar la cantidad de cuotas deja en 0 (no borra) los períodos que sobran", async () => {
    const id = Number(await compra());
    await editarCompraTarjeta(id, cambios({ cuotas_totales: 1 }));
    assert.deepEqual(await deudas(), { "2026-11": 900, "2026-12": 0, "2027-01": 0 });
    assert.equal(await bovedaDB.deudas_tarjetas.count(), 3, "no se borra ninguna fila: la sync resucitaría los resúmenes");
  });

  test("mover la compra a otra tarjeta devuelve la deuda a la vieja y la suma en la nueva", async () => {
    const id = Number(await compra({ cuotas_totales: 1 }));
    await editarCompraTarjeta(id, cambios({ cuotas_totales: 1, tarjeta_id: 2 }));
    assert.deepEqual(await deudas(1), { "2026-11": 0 });
    assert.deepEqual(await deudas(2), { "2026-11": 900 });
  });

  test("editar no toca lo que aportan las otras compras del mismo período", async () => {
    const a = Number(await compra({ cuotas_totales: 1, monto_total: 400 }));
    await compra({ cuotas_totales: 1, monto_total: 600 });
    await editarCompraTarjeta(a, cambios({ cuotas_totales: 1, monto_total: 100 }));
    assert.deepEqual(await deudas(), { "2026-11": 700 });
  });

  test("valida y no cambia nada si falla", async () => {
    const id = Number(await compra());
    await assert.rejects(editarCompraTarjeta(id, cambios({ monto_total: 0 })), /mayor a 0/);
    await assert.rejects(editarCompraTarjeta(99999, cambios()), /inexistente/);
    assert.deepEqual(await deudas(), { "2026-11": 300, "2026-12": 300, "2027-01": 300 });
  });
});

describe("borrarCompraTarjeta", () => {
  test("revierte lo que aportaba y la marca como eliminada, sin borrar la fila", async () => {
    const id = Number(await compra());
    await borrarCompraTarjeta(id);
    assert.deepEqual(await deudas(), { "2026-11": 0, "2026-12": 0, "2027-01": 0 });
    assert.equal((await bovedaDB.compras_tarjeta.get(id))?.eliminado, true);
  });

  test("no toca lo que aportan otras compras ni los pagos ya hechos", async () => {
    const a = Number(await compra({ cuotas_totales: 1, monto_total: 400 }));
    await compra({ cuotas_totales: 1, monto_total: 600 });
    const [d] = await bovedaDB.deudas_tarjetas.toArray();
    await ponerSaldo(MP, 10000);
    await pagarDeudaTarjeta(d.id!, MP, 300);
    await borrarCompraTarjeta(a);
    const despues = await bovedaDB.deudas_tarjetas.get(d.id!);
    assert.deepEqual([despues?.monto_total, despues?.monto_pagado, despues?.estado], [600, 300, "parcial"]);
  });

  test("un id inexistente no hace nada", async () => {
    await borrarCompraTarjeta(31337);
    assert.equal(await bovedaDB.deudas_tarjetas.count(), 0);
  });

  // Igual que borrarTransaccion: un segundo borrado no vuelve a revertir la compra
  // (se llevaría lo que aportaba otra del mismo período).
  test("borrar la misma compra dos veces no resta de más", async () => {
    const a = Number(await compra({ cuotas_totales: 1, monto_total: 400 }));
    await compra({ cuotas_totales: 1, monto_total: 600 });
    await borrarCompraTarjeta(a);
    await borrarCompraTarjeta(a);
    assert.deepEqual(await deudas(), { "2026-11": 600 });
  });

  test("dos borrados simultáneos de la misma compra (doble toque) tampoco restan de más", async () => {
    const a = Number(await compra({ cuotas_totales: 1, monto_total: 400 }));
    await compra({ cuotas_totales: 1, monto_total: 600 });
    await Promise.all([borrarCompraTarjeta(a), borrarCompraTarjeta(a)]);
    assert.deepEqual(await deudas(), { "2026-11": 600 });
  });

  test("editar una compra ya borrada falla y no le devuelve deuda", async () => {
    const a = Number(await compra({ cuotas_totales: 1, monto_total: 400 }));
    await borrarCompraTarjeta(a);
    await assert.rejects(
      editarCompraTarjeta(a, {
        tarjeta_id: 1,
        descripcion: "x",
        monto_total: 999,
        cuotas_totales: 1,
        moneda: "ARS",
        periodo_inicio: "2026-11",
      }),
      /inexistente/,
    );
    assert.deepEqual(await deudas(), { "2026-11": 0 });
  });
});

describe("pagarDeudaTarjeta", () => {
  const unaDeuda = async (monto = 1000) => {
    await compra({ cuotas_totales: 1, monto_total: monto });
    return (await bovedaDB.deudas_tarjetas.toArray())[0].id!;
  };

  test("un pago parcial deja la deuda 'parcial', baja el saldo y registra el egreso 'Tarjetas'", async () => {
    await ponerSaldo(MP, 5000);
    const id = await unaDeuda(1000);
    await pagarDeudaTarjeta(id, MP, 400);

    const d = await bovedaDB.deudas_tarjetas.get(id);
    assert.deepEqual([d?.monto_pagado, d?.estado], [400, "parcial"]);
    assert.equal(await saldo(MP), 4600);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.deepEqual(
      [t.tipo, t.monto, t.categoria, t.descripcion, t.moneda],
      ["egreso", 400, "Tarjetas", "Pago tarjeta período 2026-11", "ARS"],
    );
  });

  test("pagar el resto la deja 'pagada'", async () => {
    await ponerSaldo(MP, 5000);
    const id = await unaDeuda(1000);
    await pagarDeudaTarjeta(id, MP, 400);
    await pagarDeudaTarjeta(id, MP, 600);
    assert.equal((await bovedaDB.deudas_tarjetas.get(id))?.estado, "pagada");
    assert.equal(await saldo(MP), 4000);
  });

  test("una deuda o una cuenta inexistente falla sin mover nada", async () => {
    const id = await unaDeuda();
    await assert.rejects(pagarDeudaTarjeta(777, MP, 100), /Deuda inexistente/);
    await assert.rejects(pagarDeudaTarjeta(id, 777, 100), /Cuenta inexistente/);
    assert.equal(await saldo(MP), 0);
    assert.equal(await bovedaDB.transacciones.count(), 0);
    assert.equal((await bovedaDB.deudas_tarjetas.get(id))?.monto_pagado, 0);
  });
});
