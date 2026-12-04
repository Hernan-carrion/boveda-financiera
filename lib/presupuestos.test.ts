import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Presupuesto, Transaccion } from "./db.ts";
import { calcularAvances, estadoPorPct, totalPresupuestado } from "./presupuestos.ts";

const enDic = new Date(2026, 11, 10, 12).toISOString();
const enNov = new Date(2026, 10, 10, 12).toISOString();

const ppto = (extra: Partial<Presupuesto>): Presupuesto => ({
  id: 1,
  categoria: "Comida",
  monto_limite: 1000,
  moneda: "ARS",
  mes: "2026-12",
  ...extra,
});

const tx = (extra: Partial<Transaccion>): Transaccion => ({
  id: 1,
  cuenta_id: 2,
  tipo: "egreso",
  monto: 100,
  moneda: "ARS",
  categoria: "Comida",
  descripcion: "x",
  fecha: enDic,
  ...extra,
});

describe("estadoPorPct", () => {
  test("hasta 80% está ok, de 80 a 100 alerta, y pasando 100 excedido", () => {
    assert.equal(estadoPorPct(0), "ok");
    assert.equal(estadoPorPct(80), "ok");
    assert.equal(estadoPorPct(80.01), "alerta");
    assert.equal(estadoPorPct(100), "alerta");
    assert.equal(estadoPorPct(100.01), "excedido");
  });
});

describe("calcularAvances", () => {
  test("calcula gastado, restante y porcentaje del mes", () => {
    const [a] = calcularAvances([ppto({})], [tx({ monto: 250 }), tx({ monto: 250 })], "2026-12");
    assert.equal(a.gastado, 500);
    assert.equal(a.restante, 500);
    assert.equal(a.pct, 50);
    assert.equal(a.estado, "ok");
  });

  test("sólo cuenta egresos de la misma categoría, moneda y mes, y no los reintegrables", () => {
    const [a] = calcularAvances(
      [ppto({})],
      [
        tx({ monto: 100 }),
        tx({ monto: 900, categoria: "Salidas" }),
        tx({ monto: 900, moneda: "USD" }),
        tx({ monto: 900, fecha: enNov }),
        tx({ monto: 900, reintegrable: true }),
        tx({ monto: 900, tipo: "ingreso" }),
      ],
      "2026-12",
    );
    assert.equal(a.gastado, 100);
  });

  test("al pasarse del límite el restante es negativo y el estado excedido", () => {
    const [a] = calcularAvances([ppto({})], [tx({ monto: 1500 })], "2026-12");
    assert.equal(a.restante, -500);
    assert.equal(a.pct, 150);
    assert.equal(a.estado, "excedido");
  });

  test("un movimiento sin categoría cuenta contra el presupuesto de 'Sin categoría'", () => {
    const [a] = calcularAvances(
      [ppto({ categoria: "Sin categoría" })],
      [tx({ categoria: "", monto: 300 })],
      "2026-12",
    );
    assert.equal(a.gastado, 300);
  });

  test("con límite 0: 100% si hubo gasto y 0% si no", () => {
    const [conGasto] = calcularAvances([ppto({ monto_limite: 0 })], [tx({})], "2026-12");
    assert.equal(conGasto.pct, 100);
    const [sinGasto] = calcularAvances([ppto({ monto_limite: 0 })], [], "2026-12");
    assert.equal(sinGasto.pct, 0);
  });

  test("devuelve sólo los presupuestos del mes pedido, del más consumido al menos", () => {
    const r = calcularAvances(
      [
        ppto({ id: 1, categoria: "Comida", monto_limite: 1000 }),
        ppto({ id: 2, categoria: "Salidas", monto_limite: 100 }),
        ppto({ id: 3, categoria: "Hogar", mes: "2026-11" }),
      ],
      [tx({ monto: 100 }), tx({ categoria: "Salidas", monto: 90 })],
      "2026-12",
    );
    assert.deepEqual(
      r.map((a) => a.presupuesto.categoria),
      ["Salidas", "Comida"],
    );
  });

  test("un gasto del último día del mes cuenta en ese mes", () => {
    const ultimo = new Date(2026, 11, 31, 23, 30).toISOString();
    const [a] = calcularAvances([ppto({})], [tx({ fecha: ultimo, monto: 40 })], "2026-12");
    assert.equal(a.gastado, 40);
  });
});

describe("totalPresupuestado", () => {
  test("suma los límites del mes y la moneda pedidos", () => {
    const lista = [
      ppto({ monto_limite: 1000 }),
      ppto({ monto_limite: 500, categoria: "Salidas" }),
      ppto({ monto_limite: 77, moneda: "USD" }),
      ppto({ monto_limite: 999, mes: "2026-11" }),
    ];
    assert.equal(totalPresupuestado(lista, "2026-12", "ARS"), 1500);
    assert.equal(totalPresupuestado(lista, "2026-12", "USD"), 77);
    assert.equal(totalPresupuestado([], "2026-12", "ARS"), 0);
  });
});
