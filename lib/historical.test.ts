import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Cuenta, Inversion, Transaccion } from "./db.ts";
import {
  currentNetWorth,
  formatMonthLabel,
  getAvailableMonths,
  getDailyNetWorthSeries,
  getHistoricalSummary,
  monthKey,
  monthRange,
  netWorthAt,
  sameMonth,
} from "./historical.ts";

const dic = { year: 2026, month: 11 };
const enDic = (dia: number, hora = 12) => new Date(2026, 11, dia, hora).toISOString();

const cuenta = (extra: Partial<Cuenta>): Cuenta => ({
  id: 1,
  nombre: "MP",
  tipo: "digital",
  moneda: "ARS",
  saldo: 0,
  ...extra,
});

const tx = (extra: Partial<Transaccion>): Transaccion => ({
  id: 1,
  cuenta_id: 1,
  tipo: "egreso",
  monto: 100,
  moneda: "ARS",
  categoria: "Comida",
  descripcion: "x",
  fecha: enDic(10),
  ...extra,
});

describe("monthKey / sameMonth / monthRange / formatMonthLabel", () => {
  test("monthKey toma año y mes (0-11) de la fecha", () => {
    assert.deepEqual(monthKey(new Date(2026, 11, 31)), dic);
  });
  test("sameMonth compara año y mes", () => {
    assert.equal(sameMonth(dic, { year: 2026, month: 11 }), true);
    assert.equal(sameMonth(dic, { year: 2025, month: 11 }), false);
    assert.equal(sameMonth(dic, { year: 2026, month: 10 }), false);
  });
  test("monthRange va del 1 a las 00:00 al último día a las 23:59:59", () => {
    const { start, end } = monthRange(dic);
    assert.equal(start.getDate(), 1);
    assert.equal(start.getHours(), 0);
    assert.equal(end.getDate(), 31);
    assert.equal(end.getHours(), 23);
  });
  test("febrero de un año bisiesto termina el 29", () => {
    assert.equal(monthRange({ year: 2028, month: 1 }).end.getDate(), 29);
    assert.equal(monthRange({ year: 2027, month: 1 }).end.getDate(), 28);
  });
  test("la etiqueta va en español con la primera letra en mayúscula", () => {
    assert.equal(formatMonthLabel(dic), "Diciembre 2026");
    assert.equal(formatMonthLabel({ year: 2027, month: 0 }), "Enero 2027");
  });
});

describe("currentNetWorth", () => {
  test("suma los saldos de la moneda pedida", () => {
    const cuentas = [cuenta({ saldo: 100 }), cuenta({ id: 2, saldo: 50 }), cuenta({ id: 3, moneda: "USD", saldo: 7 })];
    assert.equal(currentNetWorth(cuentas, "ARS"), 150);
    assert.equal(currentNetWorth(cuentas, "USD"), 7);
    assert.equal(currentNetWorth([], "ARS"), 0);
  });
});

describe("netWorthAt: patrimonio reconstruido hacia atrás", () => {
  const cuentas = [cuenta({ saldo: 1000 })];

  test("sin movimientos posteriores es el saldo actual", () => {
    assert.equal(netWorthAt(cuentas, [tx({ fecha: enDic(1) })], new Date(2026, 11, 20)), 1000);
  });

  test("deshace los movimientos posteriores al corte: un ingreso sube el saldo, así que antes había menos", () => {
    const txs = [tx({ tipo: "ingreso", monto: 300, fecha: enDic(20) })];
    assert.equal(netWorthAt(cuentas, txs, new Date(2026, 11, 10)), 700);
  });

  test("un egreso posterior hace que antes hubiera más", () => {
    const txs = [tx({ tipo: "egreso", monto: 200, fecha: enDic(20) })];
    assert.equal(netWorthAt(cuentas, txs, new Date(2026, 11, 10)), 1200);
  });

  test("devolución cuenta como ingreso y préstamo como egreso", () => {
    const txs = [
      tx({ tipo: "devolucion", monto: 100, fecha: enDic(20) }),
      tx({ tipo: "prestamo", monto: 40, fecha: enDic(21) }),
    ];
    assert.equal(netWorthAt(cuentas, txs, new Date(2026, 11, 10)), 1000 - 100 + 40);
  });

  test("ignora otras monedas y los movimientos anteriores al corte", () => {
    const txs = [
      tx({ tipo: "ingreso", monto: 500, moneda: "USD", fecha: enDic(20) }),
      tx({ tipo: "ingreso", monto: 500, fecha: enDic(2) }),
    ];
    assert.equal(netWorthAt(cuentas, txs, new Date(2026, 11, 10)), 1000);
  });

  test("un movimiento con fecha inválida no desvía el resultado", () => {
    assert.equal(netWorthAt(cuentas, [tx({ fecha: "basura" })], new Date(2026, 11, 10)), 1000);
  });
});

describe("getHistoricalSummary", () => {
  const cuentas = [cuenta({ saldo: 5000 })];
  const txs = [
    tx({ id: 1, tipo: "ingreso", monto: 3000, categoria: "Sueldo", fecha: enDic(5) }),
    tx({ id: 2, tipo: "egreso", monto: 1000, fecha: enDic(8) }),
    tx({ id: 3, tipo: "egreso", monto: 500, reintegrable: true, fecha: enDic(9) }),
    tx({ id: 4, tipo: "egreso", monto: 700, categoria: "Cambio de divisa", fecha: enDic(9) }),
    tx({ id: 5, tipo: "ingreso", monto: 100, categoria: "Reintegros", fecha: enDic(9) }),
    tx({ id: 6, tipo: "egreso", monto: 9999, moneda: "USD", fecha: enDic(9) }),
  ];

  test("ingresos, gastos, flujo libre y tasa de ahorro del mes", () => {
    const r = getHistoricalSummary(cuentas, txs, [], dic);
    assert.equal(r.ingresos, 3000);
    assert.equal(r.gastos, 1000);
    assert.equal(r.flujoLibre, 2000);
    assert.ok(Math.abs(r.tasaAhorro - (2000 / 3000) * 100) < 1e-9);
  });

  test("cuenta los movimientos de la moneda en el mes, incluso los que no suman a ingresos ni gastos", () => {
    assert.equal(getHistoricalSummary(cuentas, txs, [], dic).movimientos, 5);
  });

  test("el patrimonio de apertura y de cierre se reconstruyen con todos los movimientos de ARS", () => {
    const r = getHistoricalSummary(cuentas, txs, [], dic);
    // Todos los movimientos son de diciembre: al cerrar no queda ninguno posterior.
    assert.equal(r.netWorthClose, 5000);
    // Al abrir hay que deshacerlos todos (ARS): +3000 +100 −1000 −500 −700.
    assert.equal(r.netWorthOpen, 5000 - (3000 + 100 - 1000 - 500 - 700));
  });

  test("sin ingresos la tasa de ahorro es 0 (no NaN)", () => {
    const r = getHistoricalSummary(cuentas, [tx({ monto: 50 })], [], dic);
    assert.equal(r.tasaAhorro, 0);
  });

  test("suma el capital de las inversiones activas de esa moneda", () => {
    const inv = (extra: Partial<Inversion>): Inversion => ({
      id: 1,
      nombre: "FCI",
      tipo: "fondo",
      capital_inicial: 1000,
      moneda: "ARS",
      estado: "activa",
      ...extra,
    });
    const r = getHistoricalSummary(
      cuentas,
      [],
      [inv({}), inv({ capital_inicial: 500 }), inv({ estado: "cerrada" }), inv({ moneda: "USD" })],
      dic,
    );
    assert.equal(r.rendimientoInversiones, 1500);
  });

  test("un mes sin movimientos da todo en cero salvo el patrimonio", () => {
    const r = getHistoricalSummary(cuentas, [], [], { year: 2026, month: 5 });
    assert.deepEqual(
      [r.ingresos, r.gastos, r.movimientos, r.netWorthOpen, r.netWorthClose],
      [0, 0, 0, 5000, 5000],
    );
  });
});

describe("getDailyNetWorthSeries", () => {
  const cuentas = [cuenta({ saldo: 1000 })];

  test("un mes pasado tiene un punto por día", () => {
    const serie = getDailyNetWorthSeries(cuentas, [], { year: 2026, month: 0 });
    assert.equal(serie.length, 31);
    assert.deepEqual([serie[0].dia, serie[0].fecha], [1, "2026-01-01"]);
    assert.equal(serie[30].fecha, "2026-01-31");
  });

  test("el patrimonio cambia el día en que entra un movimiento", () => {
    const txs = [tx({ tipo: "ingreso", monto: 300, fecha: new Date(2026, 0, 15, 12).toISOString() })];
    const serie = getDailyNetWorthSeries(cuentas, txs, { year: 2026, month: 0 });
    assert.equal(serie[13].patrimonio, 700); // día 14: todavía no entró
    assert.equal(serie[14].patrimonio, 1000); // día 15: ya entró
  });

  test("un mes futuro no tiene serie", () => {
    assert.deepEqual(getDailyNetWorthSeries(cuentas, [], { year: 2099, month: 0 }), []);
  });
});

describe("getAvailableMonths", () => {
  test("sin movimientos sólo está el mes actual", () => {
    assert.deepEqual(getAvailableMonths([]), [monthKey()]);
  });

  test("va del mes del movimiento más viejo hasta el actual, en orden ascendente", () => {
    const ahora = new Date();
    const haceTres = new Date(ahora.getFullYear(), ahora.getMonth() - 3, 15, 12).toISOString();
    const meses = getAvailableMonths([tx({ fecha: haceTres }), tx({ fecha: ahora.toISOString() })]);
    assert.equal(meses.length, 4);
    assert.deepEqual(meses[meses.length - 1], monthKey());
    for (let i = 1; i < meses.length; i++) {
      assert.ok(meses[i].year * 12 + meses[i].month > meses[i - 1].year * 12 + meses[i - 1].month);
    }
  });

  test("ignora fechas inválidas", () => {
    assert.deepEqual(getAvailableMonths([tx({ fecha: "basura" })]), [monthKey()]);
  });
});
