import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Presupuesto, Transaccion } from "./db.ts";
import { calcularAvances, ritmoDePresupuesto } from "./presupuestos.ts";
import { textoDeRitmo } from "./presupuestosRitmoTexto.ts";

const dia12 = new Date(2026, 11, 12, 12); // 12 de diciembre (31 días)

describe("ritmoDePresupuesto", () => {
  test("proyecta el mes con lo gastado hasta hoy y marca el día en que se llega al límite", () => {
    const r = ritmoDePresupuesto(24000, 50000, dia12)!; // 2000 por día
    assert.equal(r.proyectado, 62000);
    assert.equal(r.sePasa, true);
    assert.equal(r.diaEnQueSePasa, 25);
  });
  test("si el ritmo no alcanza el límite no avisa nada", () => {
    const r = ritmoDePresupuesto(12000, 50000, dia12)!;
    assert.equal(r.sePasa, false);
    assert.equal(r.diaEnQueSePasa, null);
  });
  test("si ya se pasó del límite no hay un día futuro que avisar", () => {
    const r = ritmoDePresupuesto(60000, 50000, dia12)!;
    assert.equal(r.sePasa, true);
    assert.equal(r.diaEnQueSePasa, null);
  });
  test("sin gasto o sin límite no hay ritmo", () => {
    assert.equal(ritmoDePresupuesto(0, 50000, dia12), undefined);
    assert.equal(ritmoDePresupuesto(100, 0, dia12), undefined);
  });
  test("el día 1 no divide por cero", () => {
    const r = ritmoDePresupuesto(1000, 20000, new Date(2026, 11, 1, 9))!;
    assert.equal(r.proyectado, 31000);
  });
});

describe("calcularAvances con ritmo", () => {
  const p: Presupuesto = { id: 1, categoria: "Comida", monto_limite: 50000, moneda: "ARS", mes: "2026-12" };
  const tx = (monto: number): Transaccion => ({
    cuenta_id: 1,
    tipo: "egreso",
    monto,
    moneda: "ARS",
    categoria: "Comida",
    descripcion: "x",
    fecha: new Date(2026, 11, 5, 12).toISOString(),
  });

  test("el mes en curso trae ritmo y los otros meses no", () => {
    const actual = calcularAvances([p], [tx(24000)], "2026-12", dia12);
    assert.equal(actual[0].ritmo?.sePasa, true);
    const otro = calcularAvances([{ ...p, mes: "2026-11" }], [tx(24000)], "2026-11", dia12);
    assert.equal(otro[0].ritmo, undefined);
  });

  test("textoDeRitmo avisa el día en que te pasás, y calla si todo va bien o ya se excedió", () => {
    const [va] = calcularAvances([p], [tx(24000)], "2026-12", dia12);
    assert.match(textoDeRitmo(va) ?? "", /te pasás el día 25/);
    const [bien] = calcularAvances([p], [tx(12000)], "2026-12", dia12);
    assert.equal(textoDeRitmo(bien), null);
    const [mal] = calcularAvances([p], [tx(60000)], "2026-12", dia12);
    assert.equal(textoDeRitmo(mal), null);
  });
});
