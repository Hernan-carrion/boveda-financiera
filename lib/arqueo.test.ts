import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { EFECTIVO, MP, DOLARES, ponerSaldo, reiniciarBase, saldo } from "./test-support/baseLimpia";
import { bovedaDB, type Transaccion } from "./db";
import { ajustarSaldoCuenta, ajustesDelMes } from "./arqueo";
import { CATEGORIA_AJUSTE_SALDO } from "./categorizer";

beforeEach(reiniciarBase);

describe("ajustarSaldoCuenta", () => {
  test("si el saldo real es menor, anota un egreso de la diferencia y deja el saldo real", async () => {
    await ponerSaldo(MP, 48500);
    const r = await ajustarSaldoCuenta(MP, 45000);
    assert.deepEqual(r, { moneda: "ARS", diferencia: -3500 });
    assert.equal(await saldo(MP), 45000);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.deepEqual(
      [t.cuenta_id, t.tipo, t.monto, t.moneda, t.categoria],
      [MP, "egreso", 3500, "ARS", CATEGORIA_AJUSTE_SALDO],
    );
    assert.ok(Date.now() - new Date(t.fecha).getTime() < 5000, "lleva la fecha de ahora");
  });

  test("si el saldo real es mayor, anota un ingreso", async () => {
    await ponerSaldo(MP, 1000);
    const r = await ajustarSaldoCuenta(MP, 1800);
    assert.equal(r.diferencia, 800);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.deepEqual([t.tipo, t.monto], ["ingreso", 800]);
    assert.equal(await saldo(MP), 1800);
  });

  test("si ya coincide no hace nada ni crea movimientos", async () => {
    await ponerSaldo(MP, 5000);
    assert.equal((await ajustarSaldoCuenta(MP, 5000)).diferencia, 0);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });

  test("no deja rastro de centavos flotantes", async () => {
    await ponerSaldo(MP, 0.1);
    const r = await ajustarSaldoCuenta(MP, 0.3);
    assert.equal(r.diferencia, 0.2);
    assert.equal(await saldo(MP), 0.3);
  });

  test("respeta la moneda de la cuenta y no toca las demás", async () => {
    await ponerSaldo(DOLARES, 100);
    await ponerSaldo(EFECTIVO, 777);
    const r = await ajustarSaldoCuenta(DOLARES, 90);
    assert.deepEqual(r, { moneda: "USD", diferencia: -10 });
    assert.equal(await saldo(EFECTIVO), 777);
  });

  test("rechaza un saldo que no es número y una cuenta inexistente", async () => {
    await assert.rejects(() => ajustarSaldoCuenta(MP, Number.NaN), /saldo válido/);
    await assert.rejects(() => ajustarSaldoCuenta(9999, 10), /ya no existe/);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });

  test("puede dejar el saldo en negativo (una cuenta en rojo es un dato real)", async () => {
    await ponerSaldo(MP, 100);
    await ajustarSaldoCuenta(MP, -50);
    assert.equal(await saldo(MP), -50);
  });
});

describe("ajustesDelMes", () => {
  const tx = (extra: Partial<Transaccion>): Transaccion => ({
    cuenta_id: 2,
    tipo: "egreso",
    monto: 1000,
    moneda: "ARS",
    categoria: CATEGORIA_AJUSTE_SALDO,
    descripcion: "x",
    fecha: new Date(2026, 11, 10, 12).toISOString(),
    ...extra,
  });

  test("suma los gastos e ingresos sin registrar del mes", () => {
    const r = ajustesDelMes(
      [tx({ monto: 3500 }), tx({ monto: 500 }), tx({ tipo: "ingreso", monto: 2000 })],
      "2026-12",
    );
    assert.deepEqual(r, { gastosSinRegistrar: 4000, ingresosSinRegistrar: 2000, cantidad: 3 });
  });

  test("ignora otros meses, otras categorías, eliminados, dólares y fechas rotas", () => {
    const r = ajustesDelMes(
      [
        tx({ fecha: new Date(2026, 10, 30, 12).toISOString() }),
        tx({ categoria: "Comida" }),
        tx({ eliminado: true }),
        tx({ moneda: "USD" }),
        tx({ fecha: "nada" }),
      ],
      "2026-12",
    );
    assert.deepEqual(r, { gastosSinRegistrar: 0, ingresosSinRegistrar: 0, cantidad: 0 });
  });
});
