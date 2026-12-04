import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { bovedaDB } from "./db";
import { setTarifaTurnoCompleto } from "./config";
import {
  alternarDiaSinSueldo,
  getSueldoDiarioConfig,
  setSueldoDomingos,
} from "./sueldoDiario";
import { vaciarLocalStorage } from "./test-support/entorno";

beforeEach(async () => {
  vaciarLocalStorage();
  await bovedaDB.delete();
  await bovedaDB.open();
});

const hoy = new Date(2026, 11, 4, 12);

describe("getSueldoDiarioConfig", () => {
  test("sin configurar: tarifa de turno completo, domingos incluidos y ningún día libre", async () => {
    assert.deepEqual(await getSueldoDiarioConfig(), { monto: 40000, domingos: true, diasLibres: [] });
  });

  test("sigue la tarifa de turno completo de la cuenta sueldo", async () => {
    await setTarifaTurnoCompleto(55000);
    assert.equal((await getSueldoDiarioConfig()).monto, 55000);
  });

  test("un valor guardado corrupto cae en los defaults sin romper", async () => {
    await bovedaDB.configuracion.bulkAdd([
      { clave: "sueldo_diario_dias_libres", valor: "{no es json", last_updated: "x" },
      { clave: "sueldo_diario_domingos", valor: "quizás", last_updated: "x" },
    ]);
    const c = await getSueldoDiarioConfig();
    assert.deepEqual([c.domingos, c.diasLibres], [true, []]);
  });

  test("ignora entradas que no son fechas yyyy-MM-dd", async () => {
    await bovedaDB.configuracion.add({
      clave: "sueldo_diario_dias_libres",
      valor: JSON.stringify(["2026-12-25", 7, "mañana", "2026-13-40", null]),
      last_updated: "x",
    });
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2026-12-25"]);
  });
});

describe("setSueldoDomingos", () => {
  test("apagar y volver a prender los domingos", async () => {
    await setSueldoDomingos(false);
    assert.equal((await getSueldoDiarioConfig()).domingos, false);
    await setSueldoDomingos(true);
    assert.equal((await getSueldoDiarioConfig()).domingos, true);
  });

  test("guardar dos veces reutiliza la misma fila", async () => {
    await setSueldoDomingos(false);
    await setSueldoDomingos(false);
    assert.equal(await bovedaDB.configuracion.where("clave").equals("sueldo_diario_domingos").count(), 1);
  });
});

describe("alternarDiaSinSueldo", () => {
  test("marca un día como sin sueldo y al repetir lo vuelve a activar", async () => {
    assert.equal(await alternarDiaSinSueldo("2026-12-25", hoy), "sin_sueldo");
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2026-12-25"]);
    assert.equal(await alternarDiaSinSueldo("2026-12-25", hoy), "con_sueldo");
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, []);
  });

  test("guarda varios días en orden y sin repetidos", async () => {
    await alternarDiaSinSueldo("2026-12-25", hoy);
    await alternarDiaSinSueldo("2026-12-08", hoy);
    await alternarDiaSinSueldo("2027-01-01", hoy);
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2026-12-08", "2026-12-25", "2027-01-01"]);
  });

  test("permite apagar un día anterior a hoy dentro del mes actual", async () => {
    assert.equal(await alternarDiaSinSueldo("2026-12-02", hoy), "sin_sueldo");
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2026-12-02"]);
  });

  test("al guardar descarta los días de meses que ya pasaron para que la lista no crezca", async () => {
    await alternarDiaSinSueldo("2026-12-05", hoy);
    await alternarDiaSinSueldo("2027-01-10", new Date(2027, 0, 20, 12)); // diciembre ya quedó atrás
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2027-01-10"]);
  });

  test("rechaza fechas inválidas y días de un mes que ya pasó, sin tocar nada", async () => {
    await assert.rejects(alternarDiaSinSueldo("hola", hoy), /fecha/i);
    await assert.rejects(alternarDiaSinSueldo("2026-11-30", hoy), /mes que ya pasó/);
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, []);
  });

  test("dos toques simultáneos sobre días distintos no pisan al otro", async () => {
    await Promise.all([alternarDiaSinSueldo("2026-12-24", hoy), alternarDiaSinSueldo("2026-12-25", hoy)]);
    assert.deepEqual((await getSueldoDiarioConfig()).diasLibres, ["2026-12-24", "2026-12-25"]);
  });

  test("renueva last_updated para que sincronice", async () => {
    await alternarDiaSinSueldo("2026-12-25", hoy);
    const fila = await bovedaDB.configuracion.where("clave").equals("sueldo_diario_dias_libres").first();
    assert.ok(fila?.last_updated);
  });
});
