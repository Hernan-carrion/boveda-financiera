import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { avanzarSiVencida, diaAnclaVigente, diasHasta, hoyISO, proximaFecha } from "./recordatorios.ts";

const ref = new Date(2026, 11, 15, 14, 30); // 15/12/2026

describe("hoyISO", () => {
  test("da yyyy-MM-dd en horario local con ceros a la izquierda", () => {
    assert.equal(hoyISO(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
    assert.equal(hoyISO(ref), "2026-12-15");
  });
});

describe("diasHasta", () => {
  test("hoy es 0, mañana 1 y ayer -1, sin importar la hora", () => {
    assert.equal(diasHasta("2026-12-15", ref), 0);
    assert.equal(diasHasta("2026-12-16", ref), 1);
    assert.equal(diasHasta("2026-12-14", ref), -1);
    assert.equal(diasHasta("2026-12-16", new Date(2026, 11, 15, 23, 59)), 1);
  });
  test("cruza meses y años", () => {
    assert.equal(diasHasta("2027-01-01", ref), 17);
  });
});

describe("proximaFecha", () => {
  test("mensual suma un mes y anual suma un año", () => {
    assert.equal(proximaFecha("2026-12-15", "mensual"), "2027-01-15");
    assert.equal(proximaFecha("2026-03-10", "anual"), "2027-03-10");
  });
  test("un 29/2 anual cae el 28/2 del año siguiente", () => {
    assert.equal(proximaFecha("2028-02-29", "anual"), "2029-02-28");
  });
  test("un 31 mensual cae en el último día del mes más corto", () => {
    assert.equal(proximaFecha("2026-01-31", "mensual"), "2026-02-28");
  });
});

describe("avanzarSiVencida", () => {
  test("sin repetición la fecha se deja como está, aunque esté vencida", () => {
    assert.equal(avanzarSiVencida("2020-01-01", "ninguna", ref), "2020-01-01");
  });
  test("una fecha futura o de hoy no se mueve", () => {
    assert.equal(avanzarSiVencida("2026-12-15", "mensual", ref), "2026-12-15");
    assert.equal(avanzarSiVencida("2027-05-01", "anual", ref), "2027-05-01");
  });
  test("una mensual vencida avanza de a un mes hasta quedar en el futuro", () => {
    assert.equal(avanzarSiVencida("2026-09-10", "mensual", ref), "2027-01-10");
  });
  test("una anual vencida hace años avanza hasta el próximo aniversario", () => {
    assert.equal(avanzarSiVencida("2020-03-10", "anual", ref), "2027-03-10");
  });
  test("nunca queda en el pasado", () => {
    for (const f of ["2025-01-01", "2026-06-30", "2026-12-14"]) {
      assert.ok(diasHasta(avanzarSiVencida(f, "mensual", ref), ref) >= 0, f);
    }
  });
  test("una fecha absurdamente vieja termina igual (tope de iteraciones)", () => {
    assert.equal(typeof avanzarSiVencida("1000-01-01", "mensual", ref), "string");
  });

  test("un recordatorio mensual del 31 vuelve al 31 en los meses que lo tienen", () => {
    assert.equal(avanzarSiVencida("2026-01-31", "mensual", new Date(2026, 4, 20)), "2026-05-31");
  });
  test("y en los de 30 días cae el 30", () => {
    assert.equal(avanzarSiVencida("2026-01-31", "mensual", new Date(2026, 3, 20)), "2026-04-30");
  });
  test("un 29/2 anual vuelve al 29/2 en el próximo año bisiesto", () => {
    assert.equal(avanzarSiVencida("2028-02-29", "anual", new Date(2029, 5, 1)), "2030-02-28");
    assert.equal(avanzarSiVencida("2028-02-29", "anual", new Date(2031, 5, 1)), "2032-02-29");
  });
});

describe("día ancla (el día original cuando la fecha quedó recortada)", () => {
  test("diaAnclaVigente usa el ancla sólo si la fecha es justo ese día recortado", () => {
    assert.equal(diaAnclaVigente("2026-02-28", 31), 31); // 28 = min(31, 28): consistente
    assert.equal(diaAnclaVigente("2026-04-30", 31), 31);
    assert.equal(diaAnclaVigente("2026-05-31", 31), 31);
  });
  test("si la fecha no coincide (se editó a mano) se ignora el ancla y manda el día de la fecha", () => {
    assert.equal(diaAnclaVigente("2026-02-15", 31), 15);
    assert.equal(diaAnclaVigente("2026-03-28", 31), 28); // el 28 de marzo no es un 31 recortado
  });
  test("sin ancla (undefined o null) manda el día de la fecha", () => {
    assert.equal(diaAnclaVigente("2026-02-10", undefined), 10);
    assert.equal(diaAnclaVigente("2026-02-10", null), 10);
  });
  test("proximaFecha con ancla vuelve al 31 aunque la fecha guardada sea el 28 de febrero", () => {
    assert.equal(proximaFecha("2026-02-28", "mensual", 31), "2026-03-31");
    assert.equal(proximaFecha("2026-03-31", "mensual", 31), "2026-04-30");
  });
  test("avanzarSiVencida con ancla, partiendo de una fecha ya recortada", () => {
    assert.equal(avanzarSiVencida("2026-02-28", "mensual", new Date(2026, 4, 20), 31), "2026-05-31");
  });
  test("sin ancla una fecha ya recortada sigue en su día (comportamiento anterior)", () => {
    assert.equal(avanzarSiVencida("2026-02-28", "mensual", new Date(2026, 4, 20)), "2026-05-28");
  });
});
