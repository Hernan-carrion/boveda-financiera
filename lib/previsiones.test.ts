import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { DeudaTarjeta, Prevision, Suscripcion, Tarjeta } from "./db.ts";
import {
  agruparPorDia,
  cuotasTarjetasDelPeriodo,
  ocurrenciasDelMes,
  previsionesEnMes,
  suscripcionesEnMes,
  totalesDelMes,
} from "./previsiones.ts";

const prev = (extra: Partial<Prevision>): Prevision => ({
  id: 1,
  tipo: "gasto",
  titulo: "Algo",
  fecha: "2026-12-10",
  monto: 1000,
  moneda: "ARS",
  repetir: "ninguna",
  ...extra,
});

const sub = (extra: Partial<Suscripcion>): Suscripcion => ({
  id: 1,
  descripcion: "Netflix",
  monto: 5000,
  moneda: "ARS",
  categoria: "Ocio",
  cuenta_id: 2,
  dia_cobro: 5,
  activa: true,
  ...extra,
});

const dic = { year: 2026, month: 11 }; // diciembre
const HOY = new Date(2026, 11, 1);

describe("previsionesEnMes", () => {
  test("una previsión única sólo aparece en su mes", () => {
    const p = [prev({ fecha: "2026-12-10" })];
    assert.equal(previsionesEnMes(p, dic).length, 1);
    assert.equal(previsionesEnMes(p, { year: 2027, month: 0 }).length, 0);
    assert.equal(previsionesEnMes(p, { year: 2026, month: 10 }).length, 0);
  });

  test("la mensual aparece desde su fecha en adelante, no antes", () => {
    const p = [prev({ fecha: "2026-10-15", repetir: "mensual" })];
    assert.equal(previsionesEnMes(p, { year: 2026, month: 8 }).length, 0);
    assert.equal(previsionesEnMes(p, { year: 2026, month: 9 })[0]?.fecha, "2026-10-15");
    assert.equal(previsionesEnMes(p, dic)[0]?.fecha, "2026-12-15");
    assert.equal(previsionesEnMes(p, { year: 2028, month: 2 })[0]?.fecha, "2028-03-15");
  });

  test("la mensual del 31 cae el último día de los meses cortos", () => {
    const p = [prev({ fecha: "2026-01-31", repetir: "mensual" })];
    assert.equal(previsionesEnMes(p, { year: 2026, month: 1 })[0]?.fecha, "2026-02-28");
    assert.equal(previsionesEnMes(p, { year: 2028, month: 1 })[0]?.fecha, "2028-02-29");
    assert.equal(previsionesEnMes(p, { year: 2026, month: 3 })[0]?.fecha, "2026-04-30");
  });

  test("la anual cae sólo en su mes, cada año, y el 29/2 pasa al 28/2", () => {
    const p = [prev({ fecha: "2028-02-29", repetir: "anual" })];
    assert.equal(previsionesEnMes(p, { year: 2028, month: 1 })[0]?.fecha, "2028-02-29");
    assert.equal(previsionesEnMes(p, { year: 2029, month: 1 })[0]?.fecha, "2029-02-28");
    assert.equal(previsionesEnMes(p, { year: 2029, month: 2 }).length, 0);
    assert.equal(previsionesEnMes(p, { year: 2027, month: 1 }).length, 0);
  });

  test("ignora las eliminadas y las de fecha inválida", () => {
    const p = [
      prev({ id: 1, eliminado: true }),
      prev({ id: 2, fecha: "mañana" }),
      prev({ id: 3, fecha: "2026-13-40" }),
    ];
    assert.equal(previsionesEnMes(p, dic).length, 0);
  });

  test("cumplida sólo cuenta en las que no se repiten, y las notas no tienen monto", () => {
    const unica = previsionesEnMes([prev({ cumplida: true })], dic)[0];
    const repite = previsionesEnMes([prev({ cumplida: true, repetir: "mensual" })], dic)[0];
    const nota = previsionesEnMes([prev({ tipo: "nota", monto: 999 })], dic)[0];
    assert.equal(unica.cumplida, true);
    assert.equal(repite.cumplida, false);
    assert.equal(nota.monto, 0);
  });

  test("sale ordenado por fecha y, en el mismo día, ingresos antes que gastos", () => {
    const p = [
      prev({ id: 1, fecha: "2026-12-20", titulo: "C" }),
      prev({ id: 2, fecha: "2026-12-05", tipo: "gasto", titulo: "B" }),
      prev({ id: 3, fecha: "2026-12-05", tipo: "ingreso", titulo: "A" }),
    ];
    assert.deepEqual(
      previsionesEnMes(p, dic).map((o) => o.prevision?.id),
      [3, 2, 1],
    );
  });
});

describe("suscripcionesEnMes", () => {
  test("aparecen como gasto automático en su día de cobro", () => {
    const [o] = suscripcionesEnMes([sub({ dia_cobro: 5 })], dic, HOY);
    assert.equal(o.fecha, "2026-12-05");
    assert.equal(o.tipo, "gasto");
    assert.equal(o.origen, "suscripcion");
    assert.equal(o.cumplida, false);
  });

  test("un día de cobro 31 cae el último día de un mes corto", () => {
    const [o] = suscripcionesEnMes([sub({ dia_cobro: 31 })], { year: 2027, month: 1 }, HOY);
    assert.equal(o.fecha, "2027-02-28");
  });

  test("no aparecen en meses pasados, y sí en el actual y los futuros", () => {
    const s = [sub({})];
    assert.equal(suscripcionesEnMes(s, { year: 2026, month: 10 }, HOY).length, 0);
    assert.equal(suscripcionesEnMes(s, dic, HOY).length, 1);
    assert.equal(suscripcionesEnMes(s, { year: 2027, month: 5 }, HOY).length, 1);
  });

  test("las pausadas o eliminadas no aparecen; la ya cobrada este mes se marca cumplida", () => {
    const s = [
      sub({ id: 1, activa: false }),
      sub({ id: 2, eliminado: true }),
      sub({ id: 3, ultimo_cobro_periodo: "2026-12" }),
      sub({ id: 4, ultimo_cobro_periodo: "2026-11" }),
    ];
    const out = suscripcionesEnMes(s, dic, HOY);
    assert.deepEqual(out.map((o) => [o.clave.split("-")[0], o.cumplida]), [
      ["s3", true],
      ["s4", false],
    ]);
  });
});

describe("totales y agrupación", () => {
  test("suma por tipo y moneda; libre = ingresos − gastos − ahorros; las notas no suman", () => {
    const p = [
      prev({ id: 1, tipo: "ingreso", monto: 100000 }),
      prev({ id: 2, tipo: "gasto", monto: 30000 }),
      prev({ id: 3, tipo: "ahorro", monto: 20000 }),
      prev({ id: 4, tipo: "nota", monto: 5 }),
      prev({ id: 5, tipo: "ahorro", monto: 50, moneda: "USD" }),
    ];
    const t = totalesDelMes(ocurrenciasDelMes(p, [sub({ monto: 5000 })], dic, HOY));
    assert.deepEqual(t.ARS, { gastos: 35000, ahorros: 20000, ingresos: 100000, libre: 45000 });
    assert.deepEqual(t.USD, { gastos: 0, ahorros: 50, ingresos: 0, libre: -50 });
  });

  test("un mes sin nada no tiene ninguna moneda", () => {
    assert.deepEqual(totalesDelMes([]), {});
  });

  test("agrupa por día", () => {
    const mapa = agruparPorDia(
      ocurrenciasDelMes(
        [prev({ id: 1, fecha: "2026-12-05" }), prev({ id: 2, fecha: "2026-12-05" }), prev({ id: 3, fecha: "2026-12-09" })],
        [],
        dic,
        HOY,
      ),
    );
    assert.equal(mapa.get("2026-12-05")?.length, 2);
    assert.equal(mapa.get("2026-12-09")?.length, 1);
    assert.equal(mapa.get("2026-12-01"), undefined);
  });
});

describe("cuotasTarjetasDelPeriodo", () => {
  const tarjetas: Tarjeta[] = [
    { id: 1, nombre: "Visa", dia_cierre: 20, dia_vencimiento: 5, limite: 1, moneda: "ARS" },
    { id: 2, nombre: "Amex", dia_cierre: 20, dia_vencimiento: 5, limite: 1, moneda: "USD" },
  ];
  const deuda = (extra: Partial<DeudaTarjeta>): DeudaTarjeta => ({
    tarjeta_id: 1,
    periodo: "2026-12",
    monto_total: 10000,
    monto_pagado: 0,
    estado: "pendiente",
    ...extra,
  });

  test("suma lo pendiente del período por moneda", () => {
    const out = cuotasTarjetasDelPeriodo(
      [deuda({ monto_pagado: 4000 }), deuda({ tarjeta_id: 2, monto_total: 80 }), deuda({ periodo: "2027-01", monto_total: 999 })],
      tarjetas,
      "2026-12",
    );
    assert.deepEqual(out, { ARS: 6000, USD: 80 });
  });

  test("lo ya pagado del todo no suma", () => {
    assert.deepEqual(
      cuotasTarjetasDelPeriodo([deuda({ monto_pagado: 10000, estado: "pagada" })], tarjetas, "2026-12"),
      {},
    );
  });
});
