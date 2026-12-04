import "./test-support/entorno";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Cuenta, MetaAhorro } from "./db.ts";
import { COTIZACION_USD_DEFAULT, convertir } from "./config.ts";
import { consolidarPatrimonio, progresoMeta } from "./patrimonio.ts";

const cuenta = (extra: Partial<Cuenta>): Cuenta => ({
  id: 1,
  nombre: "Cuenta",
  tipo: "digital",
  moneda: "ARS",
  saldo: 0,
  ...extra,
});

const cuentas: Cuenta[] = [
  cuenta({ id: 1, saldo: 100000 }),
  cuenta({ id: 2, saldo: 50000 }),
  cuenta({ id: 3, moneda: "USD", saldo: 100 }),
];

describe("convertir", () => {
  test("la misma moneda no cambia el monto", () => {
    assert.equal(convertir(500, "ARS", "ARS", 1200), 500);
    assert.equal(convertir(500, "USD", "USD", 1200), 500);
  });
  test("USD a ARS multiplica y ARS a USD divide por la cotización", () => {
    assert.equal(convertir(10, "USD", "ARS", 1200), 12000);
    assert.equal(convertir(12000, "ARS", "USD", 1200), 10);
  });
  test("una cotización inválida cae en la de por defecto", () => {
    assert.equal(convertir(2, "USD", "ARS", 0), 2 * COTIZACION_USD_DEFAULT);
    assert.equal(convertir(2, "USD", "ARS", -5), 2 * COTIZACION_USD_DEFAULT);
  });
});

describe("consolidarPatrimonio", () => {
  test("totaliza por moneda y consolida todo en pesos", () => {
    const r = consolidarPatrimonio(cuentas, 1000, "ARS");
    assert.deepEqual(
      [r.totalARS, r.totalUSD, r.total, r.moneda, r.cotizacionUsd],
      [150000, 100, 250000, "ARS", 1000],
    );
  });

  test("también consolida todo en dólares", () => {
    const r = consolidarPatrimonio(cuentas, 1000, "USD");
    assert.equal(r.total, 250);
  });

  test("sin cuentas el patrimonio es 0, y un saldo vacío no rompe la suma", () => {
    assert.equal(consolidarPatrimonio([], 1000).total, 0);
    const r = consolidarPatrimonio([cuenta({ saldo: undefined as unknown as number })], 1000);
    assert.equal(r.total, 0);
  });
});

describe("progresoMeta", () => {
  const meta = (extra: Partial<MetaAhorro>): MetaAhorro => ({
    id: 1,
    nombre: "Moto",
    monto_objetivo: 500000,
    moneda: "ARS",
    color_hex: "#fff",
    ...extra,
  });

  test("compara el patrimonio total contra el objetivo", () => {
    const r = progresoMeta(meta({}), cuentas, 1000);
    assert.equal(r.actual, 250000);
    assert.equal(r.pct, 50);
    assert.equal(r.falta, 250000);
  });

  test("al superar la meta el porcentaje queda en 100 y no falta nada", () => {
    const r = progresoMeta(meta({ monto_objetivo: 100000 }), cuentas, 1000);
    assert.equal(r.pct, 100);
    assert.equal(r.falta, 0);
  });

  test("una meta en dólares convierte el patrimonio a USD", () => {
    const r = progresoMeta(meta({ moneda: "USD", monto_objetivo: 500 }), cuentas, 1000);
    assert.equal(r.actual, 250);
    assert.equal(r.pct, 50);
  });

  test("un objetivo en 0 da 0% y no divide por cero", () => {
    const r = progresoMeta(meta({ monto_objetivo: 0 }), cuentas, 1000);
    assert.deepEqual([r.pct, r.falta], [0, 0]);
  });

  test("un patrimonio negativo no da porcentaje negativo", () => {
    const r = progresoMeta(meta({}), [cuenta({ saldo: -5000 })], 1000);
    assert.equal(r.pct, 0);
  });
});
