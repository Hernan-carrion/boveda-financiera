import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { reiniciarBase } from "./test-support/baseLimpia";
import { bovedaDB } from "./db";
import { calcularAvances, totalPresupuestado } from "./presupuestos";
import {
  borrarMeta,
  borrarPresupuesto,
  copiarPresupuestosAlEmpezarElMes,
  copiarPresupuestosDelMesAnterior,
  guardarPresupuesto,
} from "./presupuestosActions";

beforeEach(reiniciarBase);

const datos = { categoria: "Comida", monto_limite: 50000, moneda: "ARS" as const, mes: "2026-12" };

describe("guardarPresupuesto", () => {
  test("crea y, si ya existe el mismo (categoría, mes, moneda), sólo cambia el límite", async () => {
    assert.equal(await guardarPresupuesto(datos), "creado");
    assert.equal(await guardarPresupuesto({ ...datos, monto_limite: 70000 }), "actualizado");
    const todos = await bovedaDB.presupuestos.toArray();
    assert.equal(todos.length, 1);
    assert.equal(todos[0].monto_limite, 70000);
  });

  test("distinta categoría, mes o moneda son presupuestos distintos", async () => {
    await guardarPresupuesto(datos);
    await guardarPresupuesto({ ...datos, categoria: "Salidas" });
    await guardarPresupuesto({ ...datos, mes: "2027-01" });
    await guardarPresupuesto({ ...datos, moneda: "USD" });
    assert.equal(await bovedaDB.presupuestos.count(), 4);
  });

  test("un límite que no es mayor a 0 se rechaza", async () => {
    await assert.rejects(() => guardarPresupuesto({ ...datos, monto_limite: 0 }), /mayor a 0/);
    await assert.rejects(() => guardarPresupuesto({ ...datos, monto_limite: Number.NaN }), /mayor a 0/);
    assert.equal(await bovedaDB.presupuestos.count(), 0);
  });
});

describe("borrar es lógico", () => {
  test("borrarPresupuesto deja la fila con eliminado y ya no cuenta en avances ni totales", async () => {
    await guardarPresupuesto(datos);
    const [p] = await bovedaDB.presupuestos.toArray();
    await borrarPresupuesto(p.id as number);
    const todos = await bovedaDB.presupuestos.toArray();
    assert.equal(todos.length, 1, "la fila sigue para que el borrado se sincronice");
    assert.equal(todos[0].eliminado, true);
    assert.deepEqual(calcularAvances(todos, [], "2026-12"), []);
    assert.equal(totalPresupuestado(todos, "2026-12", "ARS"), 0);
  });

  test("volver a crear un presupuesto borrado lo revive en vez de duplicarlo", async () => {
    await guardarPresupuesto(datos);
    const [p] = await bovedaDB.presupuestos.toArray();
    await borrarPresupuesto(p.id as number);
    assert.equal(await guardarPresupuesto({ ...datos, monto_limite: 1234 }), "actualizado");
    const todos = await bovedaDB.presupuestos.toArray();
    assert.equal(todos.length, 1);
    assert.deepEqual([todos[0].eliminado, todos[0].monto_limite], [false, 1234]);
  });

  test("borrarMeta deja la fila con eliminado", async () => {
    const id = Number(
      await bovedaDB.metas_ahorro.add({ nombre: "Viaje", monto_objetivo: 1000, moneda: "USD", color_hex: "#fff" }),
    );
    await borrarMeta(id);
    assert.equal((await bovedaDB.metas_ahorro.get(id))?.eliminado, true);
  });
});

describe("copiar presupuestos del mes anterior", () => {
  const dic = { categoria: "Comida", monto_limite: 50000, moneda: "ARS" as const, mes: "2026-12" };

  test("copia los límites a enero (cruzando de año) y no pisa los que ya hay", async () => {
    await guardarPresupuesto(dic);
    await guardarPresupuesto({ ...dic, categoria: "Salidas", monto_limite: 20000 });
    await guardarPresupuesto({ ...dic, mes: "2027-01", monto_limite: 99 }); // ya existe en enero
    assert.equal(await copiarPresupuestosDelMesAnterior("2027-01"), 1);
    const enero = (await bovedaDB.presupuestos.toArray()).filter((p) => p.mes === "2027-01");
    assert.deepEqual(
      enero.map((p) => [p.categoria, p.monto_limite]).sort(),
      [["Comida", 99], ["Salidas", 20000]],
    );
  });

  test("no copia los borrados ni nada si el mes anterior está vacío", async () => {
    await guardarPresupuesto(dic);
    const [p] = await bovedaDB.presupuestos.toArray();
    await borrarPresupuesto(p.id as number);
    assert.equal(await copiarPresupuestosDelMesAnterior("2027-01"), 0);
    assert.equal(await copiarPresupuestosDelMesAnterior("2030-05"), 0);
  });

  test("al empezar el mes copia una sola vez: si los borrás después no vuelven", async () => {
    await guardarPresupuesto(dic);
    assert.equal(await copiarPresupuestosAlEmpezarElMes("2027-01"), 1);
    const [enero] = (await bovedaDB.presupuestos.toArray()).filter((p) => p.mes === "2027-01");
    await borrarPresupuesto(enero.id as number);
    assert.equal(await copiarPresupuestosAlEmpezarElMes("2027-01"), 0);
    assert.equal((await bovedaDB.presupuestos.toArray()).filter((p) => p.mes === "2027-01" && !p.eliminado).length, 0);
    // y al mes siguiente vuelve a copiar
    await guardarPresupuesto({ ...dic, mes: "2027-02" });
    assert.equal(await copiarPresupuestosAlEmpezarElMes("2027-03"), 1);
  });
});
