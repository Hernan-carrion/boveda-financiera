import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { bovedaDB } from "./db";
import { exportarJSON, importarJSON } from "./backup";
import { crearPrevision } from "./previsionesActions";
import { vaciarLocalStorage } from "./test-support/entorno";

const BASE_KEY = "boveda_sync_saldo_base";

const unGasto = (monto: number) => ({
  cuenta_id: 2,
  tipo: "egreso" as const,
  monto,
  moneda: "ARS" as const,
  categoria: "Comida",
  descripcion: `gasto ${monto}`,
  fecha: "2026-12-01T12:00:00.000Z",
  last_updated: "2026-12-01T12:00:00.000Z",
});

beforeEach(async () => {
  vaciarLocalStorage();
  await bovedaDB.delete();
  await bovedaDB.open();
});

describe("exportarJSON", () => {
  test("trae TODAS las tablas de la base, también las nuevas (guarda contra olvidos)", async () => {
    const backup = await exportarJSON();
    const enLaBase = bovedaDB.tables.map((t) => t.name).sort();
    assert.deepEqual(Object.keys(backup.data).sort(), enLaBase);
    assert.ok("previsiones" in backup.data, "las previsiones tienen que estar en el respaldo");
    assert.equal(backup.__app, "boveda-financiera");
    assert.equal(backup.version, bovedaDB.verno);
  });
});

describe("importarJSON", () => {
  test("ida y vuelta: restaura filas, ids y fechas de modificación, previsiones incluidas", async () => {
    const idTx = Number(await bovedaDB.transacciones.add(unGasto(1500)));
    const idPrev = await crearPrevision({
      tipo: "ahorro",
      titulo: "Fondo moto",
      fecha: "2027-03-10",
      monto: 20000,
      moneda: "ARS",
      repetir: "mensual",
    });
    const antes = await exportarJSON();

    await bovedaDB.delete();
    await bovedaDB.open();
    assert.equal(await bovedaDB.previsiones.count(), 0);

    await importarJSON(JSON.parse(JSON.stringify(antes)));

    assert.deepEqual((await bovedaDB.transacciones.get(idTx))?.monto, 1500);
    const prev = await bovedaDB.previsiones.get(idPrev);
    assert.equal(prev?.titulo, "Fondo moto");
    const exportada = antes.data.previsiones.find((p) => (p as { id: number }).id === idPrev) as { last_updated: string };
    assert.equal(prev?.last_updated, exportada.last_updated);
    const comoJson = (v: unknown) => JSON.parse(JSON.stringify(v));
    assert.deepEqual(comoJson((await exportarJSON()).data), comoJson(antes.data));
  });

  test("reemplaza las tablas que trae el archivo y deja como están las que no trae", async () => {
    await bovedaDB.transacciones.add(unGasto(1));
    const idPrev = await crearPrevision({
      tipo: "nota",
      titulo: "queda",
      fecha: "2027-01-01",
      monto: 0,
      moneda: "ARS",
      repetir: "ninguna",
    });
    const cuentas = await bovedaDB.cuentas.toArray();

    // Un respaldo "viejo": sin la tabla de previsiones y con una tabla que la app no conoce.
    await importarJSON({
      __app: "boveda-financiera",
      version: 9,
      exportadoEn: "2026-01-01T00:00:00.000Z",
      data: { cuentas, transacciones: [], tabla_del_futuro: [{ id: 1 }] },
    });

    assert.equal(await bovedaDB.transacciones.count(), 0, "la tabla del archivo se reemplazó");
    assert.equal((await bovedaDB.previsiones.get(idPrev))?.titulo, "queda", "la que no trae quedó intacta");
  });

  test("un archivo inválido o dañado se rechaza sin tocar nada", async () => {
    await bovedaDB.transacciones.add(unGasto(777));
    const cuentas = await bovedaDB.cuentas.toArray();
    const ok = { __app: "boveda-financiera", version: 12, exportadoEn: "x" };

    const malos: [unknown, RegExp][] = [
      [null, /no es un backup válido/],
      ["texto", /no es un backup válido/],
      [{ ...ok, __app: "otra-app", data: { cuentas } }, /no es un backup válido/],
      [{ ...ok }, /no es un backup válido/],
      [{ ...ok, data: { cuentas: "no soy una lista" } }, /dañada/],
      [{ ...ok, data: { cuentas, transacciones: [1, 2, 3] } }, /dañada/],
      [{ ...ok, data: { transacciones: [] } }, /cuentas/],
    ];
    for (const [archivo, patron] of malos) {
      await assert.rejects(importarJSON(archivo), patron);
    }
    assert.equal(await bovedaDB.transacciones.count(), 1, "los datos siguen ahí");
  });

  test("si algo falla a mitad de la restauración no queda nada a medias", async () => {
    await bovedaDB.transacciones.add(unGasto(777));
    const cuentas = await bovedaDB.cuentas.toArray();

    await assert.rejects(
      importarJSON({
        __app: "boveda-financiera",
        version: 12,
        exportadoEn: "x",
        // dos filas con el mismo id: la segunda rompe el bulkAdd
        data: { cuentas, transacciones: [{ ...unGasto(1), id: 5 }, { ...unGasto(2), id: 5 }] },
      }),
    );
    assert.equal(await bovedaDB.transacciones.count(), 1, "las transacciones originales siguen");
    assert.equal(await bovedaDB.cuentas.count(), cuentas.length, "las cuentas también");
  });

  test("después de restaurar se olvidan los saldos base de la sincronización", async () => {
    window.localStorage.setItem(BASE_KEY, JSON.stringify({ "2": 25388 }));
    await importarJSON(await exportarJSON());
    assert.equal(window.localStorage.getItem(BASE_KEY), null);
  });
});

