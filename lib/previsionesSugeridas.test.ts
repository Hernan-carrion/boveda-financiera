import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Prevision } from "./db.ts";
import { SUGERIDAS_ARGENTINA, fechaDeSugerida, sugeridasPendientes } from "./previsionesSugeridas.ts";

const sug = (id: string) => SUGERIDAS_ARGENTINA.find((s) => s.id === id)!;
const prev = (titulo: string, extra: Partial<Prevision> = {}): Prevision => ({
  id: 1,
  tipo: "ingreso",
  titulo,
  fecha: "2026-12-18",
  monto: 1,
  moneda: "ARS",
  repetir: "anual",
  ...extra,
});

describe("fechaDeSugerida", () => {
  test("una anual cae este año si todavía no pasó y al año siguiente si ya pasó", () => {
    assert.equal(fechaDeSugerida(sug("aguinaldo-2"), new Date(2026, 11, 4)), "2026-12-18");
    assert.equal(fechaDeSugerida(sug("aguinaldo-2"), new Date(2026, 11, 18)), "2026-12-18"); // hoy cuenta
    assert.equal(fechaDeSugerida(sug("aguinaldo-2"), new Date(2026, 11, 19)), "2027-12-18");
    assert.equal(fechaDeSugerida(sug("aguinaldo-1"), new Date(2026, 6, 1)), "2027-06-30");
    assert.equal(fechaDeSugerida(sug("aguinaldo-1"), new Date(2026, 0, 15)), "2026-06-30");
  });
  test("la mensual cae el 20 de este mes o, si ya pasó, el del mes que viene (cruzando de año)", () => {
    assert.equal(fechaDeSugerida(sug("monotributo"), new Date(2026, 11, 4)), "2026-12-20");
    assert.equal(fechaDeSugerida(sug("monotributo"), new Date(2026, 11, 21)), "2027-01-20");
    assert.equal(fechaDeSugerida(sug("monotributo"), new Date(2026, 1, 25)), "2026-03-20");
  });
});

describe("sugeridasPendientes", () => {
  test("sin nada cargado se sugieren todas", () => {
    assert.equal(sugeridasPendientes([]).length, SUGERIDAS_ARGENTINA.length);
  });
  test("no sugiere lo que ya cargaste (por título, sin importar mayúsculas), salvo que esté borrado", () => {
    const ids = (ps: Prevision[]) => sugeridasPendientes(ps).map((s) => s.id);
    assert.ok(!ids([prev("aguinaldo (2ª cuota)")]).includes("aguinaldo-2"));
    assert.ok(ids([prev("Aguinaldo (2ª cuota)", { eliminado: true })]).includes("aguinaldo-2"));
  });
  test("no sugiere las descartadas", () => {
    const ids = sugeridasPendientes([], ["monotributo"]).map((s) => s.id);
    assert.ok(!ids.includes("monotributo"));
    assert.ok(ids.includes("aguinaldo-1"));
  });
});
