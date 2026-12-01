import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { bovedaDB } from "./db";
import {
  actualizarPrevision,
  borrarPrevision,
  crearPrevision,
  marcarPrevisionCumplida,
  type DatosPrevision,
} from "./previsionesActions";
import { vaciarLocalStorage } from "./test-support/entorno";

const base: DatosPrevision = {
  tipo: "gasto",
  titulo: "  Seguro del auto  ",
  fecha: "2027-03-10",
  monto: 45000,
  moneda: "ARS",
  repetir: "ninguna",
};

beforeEach(async () => {
  vaciarLocalStorage();
  await bovedaDB.delete();
  await bovedaDB.open();
});

describe("crearPrevision", () => {
  test("guarda la previsión limpia, con id único y last_updated", async () => {
    const id = await crearPrevision(base);
    const p = await bovedaDB.previsiones.get(id);
    assert.equal(p?.titulo, "Seguro del auto");
    assert.equal(p?.monto, 45000);
    assert.equal(p?.cumplida, false);
    assert.ok(id > 1e12);
    assert.ok(p?.last_updated && p.last_updated > "2026-01-01");
  });

  test("una nota se guarda sin monto, aunque se pase uno", async () => {
    const id = await crearPrevision({ ...base, tipo: "nota", monto: 999 });
    assert.equal((await bovedaDB.previsiones.get(id))?.monto, 0);
  });

  test("rechaza título vacío, fecha inválida y monto no positivo", async () => {
    await assert.rejects(crearPrevision({ ...base, titulo: "   " }), /título/);
    await assert.rejects(crearPrevision({ ...base, fecha: "10/03/2027" }), /fecha/);
    await assert.rejects(crearPrevision({ ...base, fecha: "2027-02-31x" }), /fecha/);
    await assert.rejects(crearPrevision({ ...base, monto: 0 }), /monto/);
    await assert.rejects(crearPrevision({ ...base, monto: -5 }), /monto/);
    await assert.rejects(crearPrevision({ ...base, monto: Number.NaN }), /monto/);
    assert.equal(await bovedaDB.previsiones.count(), 0);
  });
});

describe("editar, cumplir y borrar", () => {
  test("actualizar cambia los datos y renueva last_updated", async () => {
    const id = await crearPrevision({ ...base, nota: "llamar al agente" });
    const antes = (await bovedaDB.previsiones.get(id))?.last_updated;
    await new Promise((r) => setTimeout(r, 5));
    await actualizarPrevision(id, { ...base, titulo: "Seguro", monto: 50000, repetir: "anual" });
    const p = await bovedaDB.previsiones.get(id);
    assert.equal(p?.titulo, "Seguro");
    assert.equal(p?.monto, 50000);
    assert.equal(p?.repetir, "anual");
    assert.equal(p?.nota, "", "la nota borrada queda vacía");
    assert.ok(p?.last_updated && antes && p.last_updated > antes);
  });

  test("marcar cumplida y desmarcar", async () => {
    const id = await crearPrevision(base);
    await marcarPrevisionCumplida(id, true);
    assert.equal((await bovedaDB.previsiones.get(id))?.cumplida, true);
    await marcarPrevisionCumplida(id, false);
    assert.equal((await bovedaDB.previsiones.get(id))?.cumplida, false);
  });

  test("borrar es lógico: la fila queda con eliminado=true", async () => {
    const id = await crearPrevision(base);
    await borrarPrevision(id);
    assert.equal((await bovedaDB.previsiones.get(id))?.eliminado, true);
    assert.equal(await bovedaDB.previsiones.count(), 1);
  });
});
