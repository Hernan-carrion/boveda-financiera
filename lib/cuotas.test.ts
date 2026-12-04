import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { CompraTarjeta, DeudaTarjeta } from "./db.ts";
import { calcularCuotas, calcularProgresoCompra, montoPorCuota } from "./cuotas.ts";

const centavos = (n: number) => Math.round(n * 100);

describe("calcularCuotas", () => {
  test("reparte en partes iguales y la última absorbe el redondeo", () => {
    const r = calcularCuotas(1000, 3, "2026-11");
    assert.deepEqual(
      r.map((c) => c.monto),
      [333.33, 333.33, 333.34],
    );
  });

  test("los períodos son consecutivos y cruzan de año", () => {
    const r = calcularCuotas(600, 3, "2026-11");
    assert.deepEqual(
      r.map((c) => [c.numero, c.periodo]),
      [
        [1, "2026-11"],
        [2, "2026-12"],
        [3, "2027-01"],
      ],
    );
  });

  test("una sola cuota es el monto entero en el período de inicio", () => {
    assert.deepEqual(calcularCuotas(1234.56, 1, "2026-12"), [
      { numero: 1, periodo: "2026-12", monto: 1234.56 },
    ]);
  });

  test("una cantidad inválida de cuotas se toma como 1; una fraccionaria, como su parte entera", () => {
    assert.equal(calcularCuotas(100, 0, "2026-12").length, 1);
    assert.equal(calcularCuotas(100, Number.NaN, "2026-12").length, 1);
    assert.equal(calcularCuotas(100, -4, "2026-12").length, 1);
    assert.equal(calcularCuotas(100, 2.9, "2026-12").length, 2);
  });

  test("la suma de las cuotas siempre cierra exacto con el total", () => {
    for (const total of [1, 99.99, 1000, 12345.67, 0.1, 777777.77]) {
      for (let n = 1; n <= 24; n++) {
        const suma = calcularCuotas(total, n, "2026-12").reduce((s, c) => s + centavos(c.monto), 0);
        assert.equal(suma, centavos(total), `total ${total} en ${n} cuotas`);
      }
    }
  });
});

describe("montoPorCuota", () => {
  test("divide el total por las cuotas", () => {
    assert.equal(montoPorCuota(1200, 12), 100);
  });
  test("con cuotas inválidas divide por 1", () => {
    assert.equal(montoPorCuota(1200, 0), 1200);
  });
});

describe("calcularProgresoCompra", () => {
  const compra: CompraTarjeta = {
    id: 1,
    tarjeta_id: 1,
    descripcion: "Heladera",
    monto_total: 900,
    cuotas_totales: 3,
    periodo_inicio: "2026-11",
    moneda: "ARS",
    fecha: "2026-11-02T12:00:00.000Z",
  };
  const deuda = (periodo: string, estado: DeudaTarjeta["estado"]): DeudaTarjeta => ({
    id: 1,
    tarjeta_id: 1,
    periodo,
    monto_total: 300,
    monto_pagado: estado === "pagada" ? 300 : 0,
    estado,
  });

  test("sin resúmenes pagos: 0 cuotas pagadas y el próximo período es el primero", () => {
    const p = calcularProgresoCompra(compra, []);
    assert.deepEqual(
      [p.cuotasPagadas, p.cuotasTotales, p.pct, p.finalizada, p.proximoPeriodo],
      [0, 3, 0, false, "2026-11"],
    );
  });

  test("cuenta sólo los períodos con el resumen pagado; uno parcial no suma", () => {
    const p = calcularProgresoCompra(compra, [deuda("2026-11", "pagada"), deuda("2026-12", "parcial")]);
    assert.equal(p.cuotasPagadas, 1);
    assert.equal(p.proximoPeriodo, "2026-12");
    assert.ok(Math.abs(p.pct - 100 / 3) < 1e-9);
    assert.equal(p.finalizada, false);
  });

  test("con todos los períodos pagos queda finalizada y sin próximo período", () => {
    const p = calcularProgresoCompra(
      compra,
      ["2026-11", "2026-12", "2027-01"].map((x) => deuda(x, "pagada")),
    );
    assert.deepEqual([p.cuotasPagadas, p.pct, p.finalizada, p.proximoPeriodo], [3, 100, true, null]);
  });

  test("un período pago después de uno impago no cambia el próximo pendiente", () => {
    const p = calcularProgresoCompra(compra, [deuda("2026-12", "pagada")]);
    assert.equal(p.cuotasPagadas, 1);
    assert.equal(p.proximoPeriodo, "2026-11");
  });
});
