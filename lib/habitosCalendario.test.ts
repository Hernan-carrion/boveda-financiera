import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { HabitoRegistro } from "./db.ts";
import { calcularRacha, diasDelMes, mapaPorFecha, mesVecino } from "./habitos.ts";

describe("diasDelMes (hábitos)", () => {
  test("un día por número, con fecha yyyy-MM-dd y día de la semana; el domingo también cuenta", () => {
    const dias = diasDelMes({ year: 2026, month: 11 });
    assert.equal(dias.length, 31);
    assert.deepEqual(dias[0], { numero: 1, fecha: "2026-12-01", diaSemana: 2 });
    assert.deepEqual(dias[5], { numero: 6, fecha: "2026-12-06", diaSemana: 0 });
    assert.equal(dias[30].fecha, "2026-12-31");
  });
  test("febrero bisiesto tiene 29 días", () => {
    assert.equal(diasDelMes({ year: 2028, month: 1 }).length, 29);
    assert.equal(diasDelMes({ year: 2027, month: 1 }).length, 28);
  });
});

describe("mesVecino (hábitos)", () => {
  test("avanza y retrocede cruzando de año", () => {
    assert.deepEqual(mesVecino({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 });
    assert.deepEqual(mesVecino({ year: 2027, month: 0 }, -1), { year: 2026, month: 11 });
  });
});

describe("mapaPorFecha (hábitos)", () => {
  test("busca el registro por fecha", () => {
    const r: HabitoRegistro = { id: 1, habito_id: 1, fecha: "2026-12-03", hecho: true };
    const m = mapaPorFecha([r]);
    assert.equal(m.get("2026-12-03"), r);
    assert.equal(m.get("2026-12-04"), undefined);
  });
});

describe("calcularRacha", () => {
  const hoy = new Date(2026, 11, 10, 12);

  test("cuenta los días consecutivos marcados hasta hoy", () => {
    assert.equal(calcularRacha(new Set(["2026-12-08", "2026-12-09", "2026-12-10"]), hoy), 3);
  });
  test("si hoy todavía no se marcó, cuenta desde ayer (la racha no se rompe por no haber abierto la app)", () => {
    assert.equal(calcularRacha(new Set(["2026-12-08", "2026-12-09"]), hoy), 2);
  });
  test("un día salteado corta la racha", () => {
    assert.equal(calcularRacha(new Set(["2026-12-06", "2026-12-07", "2026-12-09", "2026-12-10"]), hoy), 2);
  });
  test("sin marcas de hoy ni de ayer la racha es 0", () => {
    assert.equal(calcularRacha(new Set(["2026-12-05"]), hoy), 0);
    assert.equal(calcularRacha(new Set(), hoy), 0);
  });
  test("cruza el fin de mes y de año", () => {
    const marcadas = new Set(["2026-12-30", "2026-12-31", "2027-01-01"]);
    assert.equal(calcularRacha(marcadas, new Date(2027, 0, 1, 12)), 3);
  });
});
