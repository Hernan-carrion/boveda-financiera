import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { bovedaDB } from "./db";
import {
  MAX_RESPALDOS,
  activarRespaldoAutomatico,
  borrarRespaldosAutomaticos,
  listarRespaldos,
  respaldarSiCorresponde,
  restaurarRespaldo,
} from "./backupAuto";
import { vaciarLocalStorage } from "./test-support/entorno";

const dia = (n: number) => new Date(2026, 10, n, 9, 0, 0);

beforeEach(async () => {
  vaciarLocalStorage();
  await bovedaDB.delete();
  await bovedaDB.open();
  await borrarRespaldosAutomaticos();
});

describe("respaldo automático", () => {
  test("hace una copia por día y no repite en el mismo día", async () => {
    assert.equal(await respaldarSiCorresponde(dia(1)), true);
    assert.equal(await respaldarSiCorresponde(dia(1)), false);
    assert.equal(await respaldarSiCorresponde(dia(2)), true);
    const lista = await listarRespaldos();
    assert.deepEqual(lista.map((r) => r.dia), ["2026-11-02", "2026-11-01"]);
  });

  test("conserva sólo las últimas copias", async () => {
    for (let d = 1; d <= MAX_RESPALDOS + 3; d++) await respaldarSiCorresponde(dia(d));
    const lista = await listarRespaldos();
    assert.equal(lista.length, MAX_RESPALDOS);
    assert.equal(lista[0].dia, `2026-11-${String(MAX_RESPALDOS + 3).padStart(2, "0")}`);
    assert.equal(lista.at(-1)?.dia, "2026-11-04");
  });

  test("desactivado no copia nada", async () => {
    await activarRespaldoAutomatico(false);
    assert.equal(await respaldarSiCorresponde(dia(1)), false);
    assert.equal((await listarRespaldos()).length, 0);
    await activarRespaldoAutomatico(true);
    assert.equal(await respaldarSiCorresponde(dia(1)), true);
  });

  test("restaurar vuelve al estado de la copia", async () => {
    await respaldarSiCorresponde(dia(1));
    await bovedaDB.transacciones.add({
      cuenta_id: 2,
      tipo: "egreso",
      monto: 500,
      moneda: "ARS",
      categoria: "Comida",
      descripcion: "x",
      fecha: "2026-11-02T12:00:00.000Z",
    });
    assert.equal(await bovedaDB.transacciones.count(), 1);
    await restaurarRespaldo("2026-11-01");
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });

  test("restaurar una copia inexistente falla sin tocar nada", async () => {
    await assert.rejects(restaurarRespaldo("2020-01-01"), /ya no existe/);
    assert.ok((await bovedaDB.cuentas.count()) > 0);
  });
});
