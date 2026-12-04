import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Prestamo, Transaccion } from "./db.ts";
import {
  getExpenseToIncomeRatio,
  getExpensesByCategory,
  getLoanReturnRate,
  getMonthlySummary,
  getSaludFinanciera,
} from "./metrics.ts";

// Mediodía del 15: lejos de los bordes del mes en cualquier zona horaria.
const dic = new Date(2026, 11, 15);
const enDic = (dia = 15) => new Date(2026, 11, dia, 12).toISOString();
const enNov = new Date(2026, 10, 15, 12).toISOString();

const tx = (extra: Partial<Transaccion>): Transaccion => ({
  id: 1,
  cuenta_id: 2,
  tipo: "egreso",
  monto: 1000,
  moneda: "ARS",
  categoria: "Comida",
  descripcion: "x",
  fecha: enDic(),
  ...extra,
});

describe("getMonthlySummary", () => {
  test("suma ingresos y devoluciones como ingreso, y egresos aparte", () => {
    const r = getMonthlySummary(
      [
        tx({ tipo: "ingreso", monto: 800000, categoria: "Sueldo" }),
        tx({ tipo: "devolucion", monto: 5000, categoria: "Préstamos" }),
        tx({ tipo: "egreso", monto: 3000 }),
        tx({ tipo: "egreso", monto: 2000 }),
      ],
      "ARS",
      dic,
    );
    assert.deepEqual(r, { ingresos: 805000, egresos: 5000 });
  });

  test("un préstamo otorgado no es ni ingreso ni egreso", () => {
    const r = getMonthlySummary([tx({ tipo: "prestamo", monto: 9999 })], "ARS", dic);
    assert.deepEqual(r, { ingresos: 0, egresos: 0 });
  });

  test("los reintegros, los cambios de divisa y los gastos reintegrables no cuentan", () => {
    const r = getMonthlySummary(
      [
        tx({ tipo: "ingreso", monto: 500, categoria: "Reintegros" }),
        tx({ tipo: "ingreso", monto: 700, categoria: "Cambio de divisa" }),
        tx({ tipo: "egreso", monto: 900, categoria: "Cambio de divisa" }),
        tx({ tipo: "egreso", monto: 1100, reintegrable: true }),
        tx({ tipo: "egreso", monto: 300 }),
      ],
      "ARS",
      dic,
    );
    assert.deepEqual(r, { ingresos: 0, egresos: 300 });
  });

  test("filtra por moneda y por mes, e ignora fechas inválidas", () => {
    const txs = [
      tx({ monto: 100 }),
      tx({ monto: 200, moneda: "USD" }),
      tx({ monto: 400, fecha: enNov }),
      tx({ monto: 800, fecha: "no-es-fecha" }),
    ];
    assert.equal(getMonthlySummary(txs, "ARS", dic).egresos, 100);
    assert.equal(getMonthlySummary(txs, "USD", dic).egresos, 200);
    assert.equal(getMonthlySummary(txs, "ARS", new Date(2026, 10, 15)).egresos, 400);
  });

  test("sin movimientos devuelve ceros", () => {
    assert.deepEqual(getMonthlySummary([], "ARS", dic), { ingresos: 0, egresos: 0 });
  });

  test("un monto vacío o NaN no rompe la suma", () => {
    const r = getMonthlySummary(
      [tx({ monto: undefined as unknown as number }), tx({ monto: 50 })],
      "ARS",
      dic,
    );
    assert.equal(r.egresos, 50);
  });
});

describe("getExpensesByCategory", () => {
  test("agrupa por categoría y ordena de mayor a menor", () => {
    const r = getExpensesByCategory(
      [
        tx({ categoria: "Comida", monto: 100 }),
        tx({ categoria: "Salidas", monto: 500 }),
        tx({ categoria: "Comida", monto: 300 }),
      ],
      "ARS",
      dic,
    );
    assert.deepEqual(r, [
      { name: "Salidas", value: 500 },
      { name: "Comida", value: 400 },
    ]);
  });

  test("una categoría vacía va a 'Sin categoría'", () => {
    const r = getExpensesByCategory([tx({ categoria: "  ", monto: 10 })], "ARS", dic);
    assert.deepEqual(r, [{ name: "Sin categoría", value: 10 }]);
  });

  test("deja afuera ingresos, reintegrables, otro mes y otra moneda", () => {
    const r = getExpensesByCategory(
      [
        tx({ tipo: "ingreso", monto: 999 }),
        tx({ reintegrable: true, monto: 999 }),
        tx({ fecha: enNov, monto: 999 }),
        tx({ moneda: "USD", monto: 999 }),
        tx({ monto: 7 }),
      ],
      "ARS",
      dic,
    );
    assert.deepEqual(r, [{ name: "Comida", value: 7 }]);
  });
});

describe("getExpenseToIncomeRatio", () => {
  test("es egresos sobre ingresos en porcentaje", () => {
    assert.equal(getExpenseToIncomeRatio(1000, 250), 25);
    assert.equal(getExpenseToIncomeRatio(1000, 1500), 150);
  });

  test("sin ingresos: 100 si hubo egresos, 0 si no hubo nada", () => {
    assert.equal(getExpenseToIncomeRatio(0, 500), 100);
    assert.equal(getExpenseToIncomeRatio(0, 0), 0);
    assert.equal(getExpenseToIncomeRatio(-10, 5), 100);
  });
});

describe("getSaludFinanciera (50/30/20)", () => {
  const sueldo = tx({ tipo: "ingreso", monto: 100000, categoria: "Sueldo" });

  test("reparte el ingreso entre necesidades, deseos y ahorro", () => {
    const r = getSaludFinanciera(
      [
        sueldo,
        tx({ categoria: "Comida", monto: 30000 }),
        tx({ categoria: "Hogar", monto: 20000 }),
        tx({ categoria: "Salidas", monto: 20000 }),
      ],
      "ARS",
      dic,
    );
    assert.equal(r.ingresos, 100000);
    assert.equal(r.necesidades, 50000);
    assert.equal(r.deseos, 20000);
    assert.equal(r.ahorro, 30000);
    assert.equal(r.pctNecesidades, 50);
    assert.equal(r.pctDeseos, 20);
    assert.equal(r.pctAhorro, 30);
    assert.equal(r.pctNecesidades + r.pctDeseos + r.pctAhorro, 100);
  });

  test("si se gasta de más, el ahorro da negativo y los porcentajes siguen sumando 100", () => {
    const r = getSaludFinanciera(
      [sueldo, tx({ categoria: "Comida", monto: 90000 }), tx({ categoria: "Kiosco", monto: 30000 })],
      "ARS",
      dic,
    );
    assert.equal(r.ahorro, -20000);
    assert.equal(r.pctAhorro, -20);
    assert.equal(r.pctNecesidades + r.pctDeseos + r.pctAhorro, 100);
  });

  test("sin ingresos los porcentajes son 0 (no NaN ni Infinity)", () => {
    const r = getSaludFinanciera([tx({ categoria: "Comida", monto: 500 })], "ARS", dic);
    assert.deepEqual([r.pctNecesidades, r.pctDeseos, r.pctAhorro], [0, 0, 0]);
  });

  test("los gastos reintegrables y los cambios de divisa no entran", () => {
    const r = getSaludFinanciera(
      [
        sueldo,
        tx({ categoria: "Comida", monto: 5000, reintegrable: true }),
        tx({ categoria: "Cambio de divisa", monto: 40000 }),
      ],
      "ARS",
      dic,
    );
    assert.equal(r.necesidades + r.deseos, 0);
    assert.equal(r.ahorro, 100000);
  });
});

describe("getLoanReturnRate", () => {
  const prestamo = (extra: Partial<Prestamo>): Prestamo => ({
    id: 1,
    persona: "Juan",
    tipo: "otorgado",
    monto: 1000,
    moneda: "ARS",
    estado: "abierto",
    fecha_prestamo: enDic(),
    ...extra,
  });

  test("sin préstamos es 0", () => {
    assert.equal(getLoanReturnRate([]), 0);
  });

  test("cuenta lo devuelto, incluidas las devoluciones parciales", () => {
    const r = getLoanReturnRate([
      prestamo({ monto: 1000, devoluciones: [{ fecha: enDic(), monto: 250 }] }),
      prestamo({ id: 2, monto: 1000, estado: "devuelto" }),
    ]);
    assert.equal(r, 62.5);
  });

  test("un préstamo abierto sin devoluciones cuenta 0%", () => {
    assert.equal(getLoanReturnRate([prestamo({})]), 0);
  });
});
