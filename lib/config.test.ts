import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { reiniciarBase } from "./test-support/baseLimpia";
import { bovedaDB } from "./db";
import {
  COTIZACION_USD_DEFAULT,
  TARIFA_MEDIO_TURNO_DEFAULT,
  TARIFA_TURNO_COMPLETO_DEFAULT,
  getConfig,
  getCotizacionUSD,
  getMontoSueldo,
  getTarifasTurno,
  setConfig,
  setCotizacionUSD,
  setMontoSueldo,
  setTarifaMedioTurno,
  setTarifaTurnoCompleto,
} from "./config";

beforeEach(reiniciarBase);

describe("getConfig / setConfig", () => {
  test("una clave inexistente devuelve undefined", async () => {
    assert.equal(await getConfig("no_existe"), undefined);
  });
  test("guardar y leer; guardar de nuevo actualiza la misma fila", async () => {
    await setConfig("tema", "oscuro");
    await setConfig("tema", "claro");
    assert.equal(await getConfig("tema"), "claro");
    assert.equal(await bovedaDB.configuracion.where("clave").equals("tema").count(), 1);
  });
  test("renueva last_updated al guardar", async () => {
    await setConfig("x", "1");
    const antes = (await bovedaDB.configuracion.where("clave").equals("x").first())?.last_updated;
    await new Promise((r) => setTimeout(r, 5));
    await setConfig("x", "2");
    const despues = (await bovedaDB.configuracion.where("clave").equals("x").first())?.last_updated;
    assert.ok(antes && despues && despues > antes);
  });
});

describe("cotización del dólar", () => {
  test("una base nueva arranca con la cotización sembrada", async () => {
    assert.equal(await getCotizacionUSD(), 1000);
  });
  test("se guarda y se lee", async () => {
    await setCotizacionUSD(1350.5);
    assert.equal(await getCotizacionUSD(), 1350.5);
  });
  test("rechaza valores que no son un número mayor a 0 y no pisa el guardado", async () => {
    await setCotizacionUSD(1200);
    for (const v of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await assert.rejects(setCotizacionUSD(v), /mayor a 0/);
    }
    assert.equal(await getCotizacionUSD(), 1200);
  });
  test("un valor corrupto guardado cae en la cotización por defecto", async () => {
    await setConfig("cotizacion_usd", "abc");
    assert.equal(await getCotizacionUSD(), COTIZACION_USD_DEFAULT);
    await setConfig("cotizacion_usd", "-5");
    assert.equal(await getCotizacionUSD(), COTIZACION_USD_DEFAULT);
  });
});

describe("monto de sueldo", () => {
  test("sin configurar es 0", async () => {
    assert.equal(await getMontoSueldo(), 0);
  });
  test("se guarda y se lee", async () => {
    await setMontoSueldo(800000);
    assert.equal(await getMontoSueldo(), 800000);
  });
  test("rechaza montos inválidos", async () => {
    for (const v of [0, -10, Number.NaN]) await assert.rejects(setMontoSueldo(v), /mayor a 0/);
    assert.equal(await getMontoSueldo(), 0);
  });
  test("un valor guardado corrupto se lee como 0", async () => {
    await setConfig("monto_sueldo", "mucho");
    assert.equal(await getMontoSueldo(), 0);
  });
});

describe("tarifas por turno", () => {
  test("sin configurar usan los valores por defecto", async () => {
    assert.deepEqual(await getTarifasTurno(), {
      medio: TARIFA_MEDIO_TURNO_DEFAULT,
      completo: TARIFA_TURNO_COMPLETO_DEFAULT,
    });
  });
  test("cada tarifa se guarda por separado", async () => {
    await setTarifaMedioTurno(25000);
    assert.deepEqual(await getTarifasTurno(), { medio: 25000, completo: TARIFA_TURNO_COMPLETO_DEFAULT });
    await setTarifaTurnoCompleto(55000);
    assert.deepEqual(await getTarifasTurno(), { medio: 25000, completo: 55000 });
  });
  test("rechazan montos inválidos", async () => {
    await assert.rejects(setTarifaMedioTurno(0), /mayor a 0/);
    await assert.rejects(setTarifaTurnoCompleto(-1), /mayor a 0/);
  });
});
