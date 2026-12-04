import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { FERIADOS, feriadosDelAnio } from "./feriados.ts";

describe("FERIADOS (Argentina)", () => {
  test("todas las claves son fechas reales yyyy-MM-dd y tienen nombre", () => {
    for (const [fecha, f] of Object.entries(FERIADOS)) {
      const [y, m, d] = fecha.split("-").map(Number);
      const real = new Date(y, m - 1, d);
      assert.equal(
        `${real.getFullYear()}-${String(real.getMonth() + 1).padStart(2, "0")}-${String(real.getDate()).padStart(2, "0")}`,
        fecha,
        fecha,
      );
      assert.ok(f.nombre.trim().length > 0, fecha);
      assert.ok(f.tipo === "feriado" || f.tipo === "no_laborable", fecha);
    }
  });

  test("diciembre 2026: puente no laborable el 7, Inmaculada el 8 y Navidad el 25", () => {
    assert.deepEqual(FERIADOS["2026-12-07"]?.tipo, "no_laborable");
    assert.match(FERIADOS["2026-12-08"].nombre, /Inmaculada/);
    assert.equal(FERIADOS["2026-12-08"].tipo, "feriado");
    assert.match(FERIADOS["2026-12-25"].nombre, /Navidad/);
  });

  test("2027 tiene los 16 feriados nacionales y el Jueves Santo como no laborable", () => {
    const f = feriadosDelAnio(2027);
    assert.equal(f.filter(([, x]) => x.tipo === "feriado").length, 16);
    assert.deepEqual(f.filter(([, x]) => x.tipo === "no_laborable").map(([d]) => d), ["2027-03-25"]);
  });

  test("los trasladables de 2027 caen en su lunes", () => {
    assert.match(FERIADOS["2027-06-21"].nombre, /Güemes/);
    assert.match(FERIADOS["2027-08-16"].nombre, /San Martín/);
    assert.match(FERIADOS["2027-10-11"].nombre, /Diversidad/);
    assert.equal(FERIADOS["2027-06-17"], undefined);
    assert.equal(FERIADOS["2027-08-17"], undefined);
    assert.equal(FERIADOS["2027-10-12"], undefined);
  });

  test("Carnaval 2027 es lunes 8 y martes 9 de febrero", () => {
    assert.match(FERIADOS["2027-02-08"].nombre, /Carnaval/);
    assert.match(FERIADOS["2027-02-09"].nombre, /Carnaval/);
  });

  test("feriadosDelAnio devuelve sólo ese año, ordenado por fecha", () => {
    const f = feriadosDelAnio(2026).map(([d]) => d);
    assert.ok(f.every((d) => d.startsWith("2026-")));
    assert.deepEqual(f, [...f].sort());
    assert.deepEqual(feriadosDelAnio(1999), []);
  });
});
