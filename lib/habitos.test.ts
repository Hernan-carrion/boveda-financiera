import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  contarEstados,
  diaCerrado,
  estadoCelda,
  fechaISOLocal,
  inicioHabito,
  msHastaProximoCambio,
  type EstadoCelda,
} from "./habitos.ts";

// Se arman con el constructor local (año, mes0, día, hora, min, seg) para que
// los tests den lo mismo en cualquier zona horaria.
const a = (h: number, m: number, s = 0) => new Date(2026, 11, 2, h, m, s);

describe("diaCerrado (23:58)", () => {
  test("a las 23:57:59 todavía no, a las 23:58:00 sí", () => {
    assert.equal(diaCerrado(a(23, 57, 59)), false);
    assert.equal(diaCerrado(a(23, 58, 0)), true);
    assert.equal(diaCerrado(a(23, 59, 59)), true);
  });

  test("durante el día no está cerrado", () => {
    assert.equal(diaCerrado(a(0, 0)), false);
    assert.equal(diaCerrado(a(12, 30)), false);
    assert.equal(diaCerrado(a(23, 0)), false);
  });
});

describe("estadoCelda", () => {
  const base = { inicio: "2026-11-20", hoy: "2026-12-02", cerrado: false };

  test("marcada = completa, aunque sea un día futuro o anterior al hábito", () => {
    assert.equal(estadoCelda({ ...base, fecha: "2026-12-01", hecho: true }), "completa");
    assert.equal(estadoCelda({ ...base, fecha: "2026-12-10", hecho: true }), "completa");
    assert.equal(estadoCelda({ ...base, fecha: "2026-11-01", hecho: true }), "completa");
  });

  test("un día pasado sin marcar es incompleto", () => {
    assert.equal(estadoCelda({ ...base, fecha: "2026-12-01", hecho: false }), "incompleta");
    assert.equal(estadoCelda({ ...base, fecha: "2026-11-20", hecho: false }), "incompleta");
  });

  test("antes de que existiera el hábito no cuenta como falta", () => {
    assert.equal(estadoCelda({ ...base, fecha: "2026-11-19", hecho: false }), "previa");
  });

  test("hoy: pendiente hasta las 23:58 y rojo después", () => {
    assert.equal(estadoCelda({ ...base, fecha: "2026-12-02", hecho: false }), "pendiente");
    assert.equal(
      estadoCelda({ ...base, cerrado: true, fecha: "2026-12-02", hecho: false }),
      "incompleta",
    );
  });

  test("hoy cerrado pero marcado sigue completo", () => {
    assert.equal(
      estadoCelda({ ...base, cerrado: true, fecha: "2026-12-02", hecho: true }),
      "completa",
    );
  });

  test("los días que vienen son futuros (no se pueden marcar)", () => {
    assert.equal(estadoCelda({ ...base, fecha: "2026-12-03", hecho: false }), "futura");
    assert.equal(
      estadoCelda({ ...base, cerrado: true, fecha: "2026-12-03", hecho: false }),
      "futura",
    );
  });
});

describe("inicioHabito", () => {
  const hoy = "2026-12-02";

  test("usa el día de creación", () => {
    const creado = new Date(2026, 10, 25, 15, 0).toISOString();
    assert.equal(inicioHabito({ last_updated: creado }, [], hoy), "2026-11-25");
  });

  test("si se marcó un día anterior a la creación, arranca ahí", () => {
    const creado = new Date(2026, 10, 25, 15, 0).toISOString();
    assert.equal(inicioHabito({ last_updated: creado }, ["2026-11-20", "2026-11-28"], hoy), "2026-11-20");
  });

  test("sin fecha de creación ni marcas, no hay pasado que reprochar", () => {
    assert.equal(inicioHabito({}, [], hoy), hoy);
    assert.equal(inicioHabito({ last_updated: "basura" }, [], hoy), hoy);
  });

  test("una fecha de creación en el futuro (reloj corrido) no pasa de hoy", () => {
    const futuro = new Date(2026, 11, 20, 10, 0).toISOString();
    assert.equal(inicioHabito({ last_updated: futuro }, [], hoy), hoy);
  });
});

describe("msHastaProximoCambio", () => {
  test("de día, falta hasta las 23:58", () => {
    assert.equal(msHastaProximoCambio(a(23, 0)), 58 * 60 * 1000);
    assert.equal(msHastaProximoCambio(a(23, 57, 0)), 60 * 1000);
  });

  test("pasadas las 23:58, falta hasta la medianoche", () => {
    assert.equal(msHastaProximoCambio(a(23, 58, 0)), 2 * 60 * 1000);
    assert.equal(msHastaProximoCambio(a(23, 59, 30)), 30 * 1000);
  });

  test("nunca devuelve menos de un segundo", () => {
    assert.ok(msHastaProximoCambio(new Date(2026, 11, 2, 23, 59, 59, 999)) >= 1000);
  });
});

describe("contarEstados / fechaISOLocal", () => {
  test("cuenta completas e incompletas e ignora el resto", () => {
    const estados: EstadoCelda[] = ["completa", "completa", "incompleta", "pendiente", "futura", "previa"];
    assert.deepEqual(contarEstados(estados), { completas: 2, incompletas: 1 });
  });

  test("fecha local con ceros a la izquierda", () => {
    assert.equal(fechaISOLocal(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  });
});
