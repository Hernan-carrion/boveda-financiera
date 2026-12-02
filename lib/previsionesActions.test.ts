import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { bovedaDB } from "./db";
import {
  actualizarPrevision,
  borrarPrevision,
  crearPrevision,
  marcarPrevisionCumplida,
  registrarPrevisionComoMovimiento,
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

describe("registrarPrevisionComoMovimiento", () => {
  const saldo = async (id: number) => (await bovedaDB.cuentas.get(id))?.saldo;

  test("un gasto resta de la cuenta, crea el movimiento y queda cumplida", async () => {
    await bovedaDB.cuentas.update(2, { saldo: 100000 });
    const id = await crearPrevision(base);
    const tx = await registrarPrevisionComoMovimiento(id, 2);

    assert.equal(await saldo(2), 55000);
    const t = await bovedaDB.transacciones.get(tx);
    assert.deepEqual([t?.tipo, t?.monto, t?.descripcion, t?.cuenta_id], ["egreso", 45000, "Seguro del auto", 2]);
    assert.equal((await bovedaDB.previsiones.get(id))?.cumplida, true);
  });

  test("un ingreso suma, y se puede registrar con otro monto del previsto", async () => {
    await bovedaDB.cuentas.update(2, { saldo: 1000 });
    const id = await crearPrevision({ ...base, tipo: "ingreso", titulo: "Aguinaldo", monto: 150000 });
    await registrarPrevisionComoMovimiento(id, 2, 140000);
    assert.equal(await saldo(2), 141000);
  });

  test("un doble toque no registra dos veces", async () => {
    await bovedaDB.cuentas.update(2, { saldo: 100000 });
    const id = await crearPrevision(base);
    const resultados = await Promise.allSettled([
      registrarPrevisionComoMovimiento(id, 2),
      registrarPrevisionComoMovimiento(id, 2),
    ]);
    assert.equal(resultados.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(await saldo(2), 55000);
    assert.equal(await bovedaDB.transacciones.count(), 1);
  });

  test("una previsión que se repite no se marca cumplida y se puede registrar de nuevo", async () => {
    await bovedaDB.cuentas.update(2, { saldo: 100000 });
    const id = await crearPrevision({ ...base, repetir: "mensual" });
    await registrarPrevisionComoMovimiento(id, 2);
    await registrarPrevisionComoMovimiento(id, 2);
    assert.equal(await saldo(2), 10000);
    assert.notEqual((await bovedaDB.previsiones.get(id))?.cumplida, true);
  });

  test("rechaza ahorros y notas, cuentas de otra moneda, eliminadas y cuentas inexistentes sin tocar nada", async () => {
    await bovedaDB.cuentas.update(2, { saldo: 100000 });
    const ahorro = await crearPrevision({ ...base, tipo: "ahorro" });
    const nota = await crearPrevision({ ...base, tipo: "nota" });
    const usd = await crearPrevision({ ...base, moneda: "USD" });
    const borrada = await crearPrevision(base);
    await borrarPrevision(borrada);

    await assert.rejects(registrarPrevisionComoMovimiento(ahorro, 2), /gasto o un ingreso/);
    await assert.rejects(registrarPrevisionComoMovimiento(nota, 2), /gasto o un ingreso/);
    await assert.rejects(registrarPrevisionComoMovimiento(usd, 2), /ARS.*USD/);
    await assert.rejects(registrarPrevisionComoMovimiento(borrada, 2), /ya no existe/);
    await assert.rejects(registrarPrevisionComoMovimiento(usd, 999), /cuenta/i);
    assert.equal(await saldo(2), 100000);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });
});
