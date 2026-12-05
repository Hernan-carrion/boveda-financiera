import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Cuenta, Prevision } from "./db.ts";
import type { DatosCalendario } from "./previsiones.ts";
import { riesgoDelMes } from "./riesgo.ts";

const hoy = new Date(2026, 11, 4, 12); // viernes 4: quedan 28 días (4 al 31)
const cuenta = (saldo: number, extra: Partial<Cuenta> = {}): Cuenta => ({
  id: 1,
  nombre: "Mercado Pago",
  tipo: "digital",
  moneda: "ARS",
  saldo,
  ...extra,
});
const prev = (extra: Partial<Prevision>): Prevision => ({
  id: Math.floor(Math.random() * 1e9),
  tipo: "gasto",
  titulo: "Algo",
  fecha: "2026-12-10",
  monto: 1000,
  moneda: "ARS",
  repetir: "ninguna",
  cumplida: false,
  ...extra,
});
const datos = (previsiones: Prevision[] = []): DatosCalendario => ({
  previsiones,
  suscripciones: [],
  tarjetas: [],
  deudas: [],
});

describe("riesgoDelMes", () => {
  test("sin cuentas en pesos no hay nada que evaluar", () => {
    assert.equal(riesgoDelMes(datos(), [], hoy), null);
    assert.equal(riesgoDelMes(datos(), [cuenta(100, { moneda: "USD" })], hoy), null);
  });

  test("sin previsiones el saldo no se mueve: el más bajo es el de hoy y el margen se reparte por día", () => {
    const r = riesgoDelMes(datos(), [cuenta(28000)], hoy)!;
    assert.equal(r.saldoHoy, 28000);
    assert.equal(r.saldoFinMes, 28000);
    assert.deepEqual(r.diaMasBajo, { fecha: "2026-12-04", saldo: 28000 });
    assert.equal(r.primerDiaNegativo, null);
    assert.equal(r.diasRestantes, 28);
    assert.equal(r.gastoDiarioSeguro, 1000);
  });

  test("un gasto grande antes de un ingreso marca el día más bajo y el primer día en rojo", () => {
    const r = riesgoDelMes(
      datos([
        prev({ fecha: "2026-12-10", monto: 60000 }),
        prev({ tipo: "ingreso", fecha: "2026-12-20", monto: 100000 }),
      ]),
      [cuenta(48500)],
      hoy,
    )!;
    assert.deepEqual(r.diaMasBajo, { fecha: "2026-12-10", saldo: -11500 });
    assert.deepEqual(r.primerDiaNegativo, { fecha: "2026-12-10", saldo: -11500 });
    assert.equal(r.saldoFinMes, 88500);
    assert.equal(r.gastoDiarioSeguro, 0);
  });

  test("el gasto diario seguro respeta el punto más bajo, no sólo el saldo de fin de mes", () => {
    const r = riesgoDelMes(
      datos([
        prev({ fecha: "2026-12-05", monto: 40000 }),
        prev({ tipo: "ingreso", fecha: "2026-12-30", monto: 200000 }),
      ]),
      [cuenta(48500)],
      hoy,
    )!;
    assert.equal(r.diaMasBajo.saldo, 8500);
    assert.equal(r.gastoDiarioSeguro, Math.floor(8500 / 28));
  });

  test("los ahorros previstos bajan lo disponible y por lo tanto lo que se puede gastar", () => {
    const r = riesgoDelMes(datos([prev({ tipo: "ahorro", fecha: "2026-12-15", monto: 14000 })]), [cuenta(28000)], hoy)!;
    assert.equal(r.disponible, 14000);
    assert.equal(r.gastoDiarioSeguro, 500);
    assert.equal(r.saldoFinMes, 28000); // el ahorro sigue en la cuenta
  });

  test("lo ya cumplido no cuenta y el último día del mes entra", () => {
    const r = riesgoDelMes(
      datos([prev({ fecha: "2026-12-10", monto: 99999, cumplida: true }), prev({ fecha: "2026-12-31", monto: 8000 })]),
      [cuenta(28000)],
      hoy,
    )!;
    assert.deepEqual(r.diaMasBajo, { fecha: "2026-12-31", saldo: 20000 });
    assert.equal(r.saldoFinMes, 20000);
  });

  test("el último día del mes queda 1 día restante", () => {
    const r = riesgoDelMes(datos(), [cuenta(5000)], new Date(2026, 11, 31, 9))!;
    assert.equal(r.diasRestantes, 1);
    assert.equal(r.gastoDiarioSeguro, 5000);
  });
});
