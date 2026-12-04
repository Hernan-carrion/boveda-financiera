import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { DiaTrabajado } from "./db.ts";
import {
  diasDelMes,
  diasLaboralesDelMes,
  estimarSueldoMensual,
  mapaPorFecha,
  mesVecino,
  siguienteTurno,
  totalesDelMes,
} from "./sueldo.ts";

const dic = { year: 2026, month: 11 };

describe("diasLaboralesDelMes", () => {
  test("cuenta de lunes a sábado: diciembre 2026 tiene 31 días y 4 domingos", () => {
    assert.equal(diasLaboralesDelMes(dic), 27);
  });
  test("excluye el domingo y no el sábado: noviembre 2026 tiene 5 domingos y 4 sábados", () => {
    assert.equal(diasLaboralesDelMes({ year: 2026, month: 10 }), 25); // 30 días − 5 domingos
  });
  test("febrero común y bisiesto", () => {
    assert.equal(diasLaboralesDelMes({ year: 2027, month: 1 }), 24); // 28 días, 4 domingos
    assert.equal(diasLaboralesDelMes({ year: 2028, month: 1 }), 25); // 29 días, 4 domingos
  });
});

describe("estimarSueldoMensual", () => {
  test("multiplica los días laborales por cada tarifa", () => {
    assert.deepEqual(estimarSueldoMensual(dic, { medio: 20000, completo: 40000 }), {
      diasLaborales: 27,
      totalMedioTurno: 540000,
      totalTurnoCompleto: 1080000,
    });
  });
});

describe("mesVecino", () => {
  test("avanza y retrocede cruzando de año", () => {
    assert.deepEqual(mesVecino(dic, 1), { year: 2027, month: 0 });
    assert.deepEqual(mesVecino({ year: 2027, month: 0 }, -1), dic);
    assert.deepEqual(mesVecino(dic, 0), dic);
    assert.deepEqual(mesVecino(dic, 13), { year: 2028, month: 0 });
  });
});

describe("diasDelMes", () => {
  const dias = diasDelMes(dic);
  test("hay un día por número, con fecha yyyy-MM-dd", () => {
    assert.equal(dias.length, 31);
    assert.deepEqual([dias[0].numero, dias[0].fecha], [1, "2026-12-01"]);
    assert.equal(dias[30].fecha, "2026-12-31");
  });
  test("el 1/12/2026 es martes y el 6 (domingo) no es laboral", () => {
    assert.equal(dias[0].diaSemana, 2);
    assert.equal(dias[5].diaSemana, 0);
    assert.equal(dias[5].esLaboral, false);
    assert.equal(dias[4].esLaboral, true); // sábado 5
  });
  test("la cantidad de laborales coincide con diasLaboralesDelMes", () => {
    assert.equal(dias.filter((d) => d.esLaboral).length, diasLaboralesDelMes(dic));
  });
});

describe("mapaPorFecha y totalesDelMes", () => {
  const dia = (fecha: string, turno: DiaTrabajado["turno"], monto: number): DiaTrabajado => ({
    fecha,
    turno,
    monto,
  });
  const dias = [
    dia("2026-12-01", "completo", 40000),
    dia("2026-12-02", "medio", 20000),
    dia("2026-12-03", "medio", 20000),
    dia("2026-12-04", "ninguno", 0),
  ];

  test("mapaPorFecha busca por fecha", () => {
    const m = mapaPorFecha(dias);
    assert.equal(m.get("2026-12-02")?.turno, "medio");
    assert.equal(m.get("2026-12-30"), undefined);
  });

  test("totalesDelMes cuenta los turnos y suma el monto congelado de cada día", () => {
    assert.deepEqual(totalesDelMes(dias), {
      diasTrabajados: 3,
      diasMedioTurno: 2,
      diasTurnoCompleto: 1,
      total: 80000,
    });
  });

  test("un día en 'ninguno' no suma aunque tenga monto", () => {
    assert.equal(totalesDelMes([dia("2026-12-04", "ninguno", 999)]).total, 0);
  });

  test("sin días todo da cero", () => {
    assert.deepEqual(totalesDelMes([]), { diasTrabajados: 0, diasMedioTurno: 0, diasTurnoCompleto: 0, total: 0 });
  });
});

describe("siguienteTurno", () => {
  test("rota ninguno → medio → completo → ninguno", () => {
    assert.equal(siguienteTurno("ninguno"), "medio");
    assert.equal(siguienteTurno("medio"), "completo");
    assert.equal(siguienteTurno("completo"), "ninguno");
  });
});
