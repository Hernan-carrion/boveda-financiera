import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { DeudaTarjeta, Suscripcion, Tarjeta } from "./db.ts";
import {
  descuentoMensualPorMoneda,
  previewPagoTarjeta,
  suscripcionesDescontables,
} from "./reintegroTarjeta.ts";

const sub = (extra: Partial<Suscripcion>): Suscripcion => ({
  id: 1,
  descripcion: "Netflix",
  monto: 5000,
  moneda: "ARS",
  categoria: "Suscripciones",
  cuenta_id: 2,
  dia_cobro: 5,
  activa: true,
  descuenta_de_tarjeta: true,
  ...extra,
});

const tarjeta = (extra: Partial<Tarjeta>): Tarjeta => ({
  id: 1,
  nombre: "Visa",
  dia_cierre: 20,
  dia_vencimiento: 5,
  limite: 1,
  moneda: "ARS",
  ...extra,
});

const deuda = (extra: Partial<DeudaTarjeta>): DeudaTarjeta => ({
  id: 1,
  tarjeta_id: 1,
  periodo: "2026-12",
  monto_total: 10000,
  monto_pagado: 0,
  estado: "pendiente",
  ...extra,
});

describe("suscripcionesDescontables", () => {
  test("sólo las activas, no eliminadas y marcadas para descontar", () => {
    const r = suscripcionesDescontables([
      sub({ id: 1 }),
      sub({ id: 2, activa: false }),
      sub({ id: 3, eliminado: true }),
      sub({ id: 4, descuenta_de_tarjeta: false }),
      sub({ id: 5, descuenta_de_tarjeta: undefined }),
    ]);
    assert.deepEqual(r.map((s) => s.id), [1]);
  });
});

describe("descuentoMensualPorMoneda", () => {
  test("suma por moneda y redondea a centavos", () => {
    const r = descuentoMensualPorMoneda([
      sub({ monto: 0.1 }),
      sub({ monto: 0.2 }),
      sub({ monto: 10, moneda: "USD" }),
    ]);
    assert.deepEqual(r, { ARS: 0.3, USD: 10 });
  });
  test("sin suscripciones no hay descuento", () => {
    assert.deepEqual(descuentoMensualPorMoneda([]), {});
  });
});

describe("previewPagoTarjeta", () => {
  test("resta el descuento mensual al saldo pendiente del período", () => {
    const r = previewPagoTarjeta([deuda({ monto_pagado: 2000 })], [tarjeta({})], { ARS: 3000 });
    assert.deepEqual(r, [{ periodo: "2026-12", moneda: "ARS", bruto: 8000, descuento: 3000, neto: 5000, detalle: [{ tarjeta_id: 1, nombre: "Visa", monto: 8000 }] }]);
  });

  test("suma las tarjetas del mismo período y aplica el descuento una sola vez", () => {
    const r = previewPagoTarjeta(
      [deuda({ id: 1, tarjeta_id: 1 }), deuda({ id: 2, tarjeta_id: 2, monto_total: 5000 })],
      [tarjeta({ id: 1 }), tarjeta({ id: 2, nombre: "Master" })],
      { ARS: 3000 },
    );
    assert.equal(r.length, 1);
    assert.deepEqual([r[0].bruto, r[0].descuento, r[0].neto], [15000, 3000, 12000]);
  });

  test("los períodos ya pagados no aparecen", () => {
    const r = previewPagoTarjeta([deuda({ monto_pagado: 10000, estado: "pagada" })], [tarjeta({})], {});
    assert.deepEqual(r, []);
  });

  test("ordena del período más próximo al más lejano", () => {
    const r = previewPagoTarjeta(
      [deuda({ id: 1, periodo: "2027-02" }), deuda({ id: 2, periodo: "2026-12" })],
      [tarjeta({})],
      {},
    );
    assert.deepEqual(r.map((f) => f.periodo), ["2026-12", "2027-02"]);
  });

  test("separa las monedas y no mezcla el descuento de una con la otra", () => {
    const r = previewPagoTarjeta(
      [deuda({ id: 1, tarjeta_id: 1 }), deuda({ id: 2, tarjeta_id: 2, monto_total: 50 })],
      [tarjeta({ id: 1 }), tarjeta({ id: 2, moneda: "USD" })],
      { ARS: 1000 },
    );
    assert.deepEqual(
      r.map((f) => [f.moneda, f.bruto, f.descuento, f.neto]),
      [
        ["ARS", 10000, 1000, 9000],
        ["USD", 50, 0, 50],
      ],
    );
  });

  test("si las suscripciones superan al resumen el neto da negativo", () => {
    const r = previewPagoTarjeta([deuda({ monto_total: 1000 })], [tarjeta({})], { ARS: 3000 });
    assert.equal(r[0].neto, -2000);
  });

  test("una deuda de una tarjeta que ya no existe se ignora", () => {
    assert.deepEqual(previewPagoTarjeta([deuda({ tarjeta_id: 99 })], [tarjeta({})], {}), []);
  });
});
