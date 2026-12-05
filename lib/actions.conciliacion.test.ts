import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { MP, ponerSaldo, reiniciarBase, saldo } from "./test-support/baseLimpia";
import { bovedaDB, type Prevision } from "./db";
import type { ResultadoGasto } from "./categorizer";
import { borrarTransaccion, cobrarIngresoExtra, cobrarSueldo, registrarTransaccion } from "./actions";
import { fechaIso } from "./previsiones";

beforeEach(reiniciarBase);

const ahora = new Date();
const hoy = fechaIso(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());

async function previsionar(extra: Partial<Prevision> = {}): Promise<number> {
  return Number(
    await bovedaDB.previsiones.add({
      tipo: "gasto",
      titulo: "Alquiler",
      fecha: hoy,
      monto: 30000,
      moneda: "ARS",
      repetir: "ninguna",
      cumplida: false,
      ...extra,
    }),
  );
}
const cumplida = async (id: number) => !!(await bovedaDB.previsiones.get(id))?.cumplida;

const gasto = (extra: Partial<ResultadoGasto> = {}): ResultadoGasto => ({
  monto: 30000,
  moneda: "ARS",
  cuenta: "Mercado Pago",
  tipo: "egreso",
  categoria: "Hogar",
  descripcion: "alquiler",
  textoOriginal: "alquiler 30000",
  reintegrable: false,
  ...extra,
});

describe("registrar un gasto o ingreso cumple la previsión que lo anticipaba", () => {
  test("un gasto del mismo monto tilda la previsión de gasto y el saldo baja una sola vez", async () => {
    await ponerSaldo(MP, 100000);
    const id = await previsionar();
    await registrarTransaccion(gasto());
    assert.equal(await cumplida(id), true);
    assert.equal(await saldo(MP), 70000);
  });

  test("un gasto de otro monto no toca la previsión", async () => {
    const id = await previsionar();
    await registrarTransaccion(gasto({ monto: 1500 }));
    assert.equal(await cumplida(id), false);
  });

  test("un ingreso no cumple una previsión de gasto, y sí una de ingreso", async () => {
    const g = await previsionar();
    const i = await previsionar({ tipo: "ingreso", titulo: "Venta", monto: 30000 });
    await registrarTransaccion(gasto({ tipo: "ingreso" }));
    assert.equal(await cumplida(g), false);
    assert.equal(await cumplida(i), true);
  });

  test("un préstamo o una devolución no concilian nada", async () => {
    const id = await previsionar();
    await registrarTransaccion(gasto({ tipo: "prestamo" }));
    assert.equal(await cumplida(id), false);
  });

  test("tilda una sola previsión aunque haya dos iguales", async () => {
    const a = await previsionar();
    const b = await previsionar();
    await registrarTransaccion(gasto());
    assert.deepEqual([await cumplida(a), await cumplida(b)], [true, false]);
  });

  test("una previsión que se repite no se tilda", async () => {
    const id = await previsionar({ repetir: "mensual" });
    await registrarTransaccion(gasto());
    assert.equal(await cumplida(id), false);
  });

  test("una previsión mensual se cumple sólo en la ocurrencia de este mes", async () => {
    const id = await previsionar({ repetir: "mensual", fecha: "2026-01-" + hoy.slice(8) });
    await registrarTransaccion(gasto());
    const p = await bovedaDB.previsiones.get(id);
    assert.deepEqual(p?.cumplidas_meses, [hoy.slice(0, 7)]);
    assert.notEqual(p?.cumplida, true);
    // El mismo gasto otra vez ya no encuentra nada que cumplir este mes.
    await registrarTransaccion(gasto());
    assert.deepEqual((await bovedaDB.previsiones.get(id))?.cumplidas_meses, [hoy.slice(0, 7)]);
  });

  test("sin previsiones el movimiento se registra igual", async () => {
    await ponerSaldo(MP, 5000);
    await registrarTransaccion(gasto({ monto: 1000 }));
    assert.equal(await saldo(MP), 4000);
  });
});

describe("cobrar el sueldo o un ingreso extra también concilia", () => {
  test("cobrarSueldo tilda el sueldo previsto del mismo monto", async () => {
    const id = await previsionar({ tipo: "ingreso", titulo: "Sueldo", monto: 40000 });
    await cobrarSueldo(40000);
    assert.equal(await cumplida(id), true);
    assert.equal(await saldo(MP), 40000);
  });

  test("cobrarIngresoExtra tilda el ingreso previsto del mismo monto", async () => {
    const id = await previsionar({ tipo: "ingreso", titulo: "Comisión", monto: 12000 });
    await cobrarIngresoExtra("Comisiones", 12000);
    assert.equal(await cumplida(id), true);
  });
});

describe("borrar el movimiento reabre la previsión que cumplió", () => {
  test("un gasto único vuelve a quedar pendiente y la plata se devuelve a la cuenta", async () => {
    await ponerSaldo(MP, 100000);
    const id = await previsionar();
    const txId = Number(await registrarTransaccion(gasto()));
    assert.equal((await bovedaDB.transacciones.get(txId))?.prevision_id, id);
    assert.equal(await cumplida(id), true);
    await borrarTransaccion(txId);
    assert.equal(await cumplida(id), false);
    assert.equal(await saldo(MP), 100000);
  });

  test("una mensual reabre sólo la ocurrencia del mes del movimiento", async () => {
    const id = await previsionar({ repetir: "mensual", fecha: "2026-01-" + hoy.slice(8), cumplidas_meses: ["2025-12"] });
    const txId = Number(await registrarTransaccion(gasto()));
    assert.deepEqual((await bovedaDB.previsiones.get(id))?.cumplidas_meses, ["2025-12", hoy.slice(0, 7)]);
    await borrarTransaccion(txId);
    assert.deepEqual((await bovedaDB.previsiones.get(id))?.cumplidas_meses, ["2025-12"]);
  });

  test("el cobro de sueldo también deja el vínculo", async () => {
    const id = await previsionar({ tipo: "ingreso", titulo: "Sueldo", monto: 40000 });
    await cobrarSueldo(40000);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.equal(t.prevision_id, id);
    await borrarTransaccion(t.id as number);
    assert.equal(await cumplida(id), false);
  });

  test("un movimiento sin previsión se borra igual y no toca otras previsiones cumplidas", async () => {
    const otra = await previsionar({ cumplida: true, monto: 777 });
    const txId = Number(await registrarTransaccion(gasto({ monto: 123 })));
    assert.equal((await bovedaDB.transacciones.get(txId))?.prevision_id, undefined);
    await borrarTransaccion(txId);
    assert.equal(await cumplida(otra), true);
  });

  test("si la previsión ya fue borrada, borrar el movimiento no falla", async () => {
    const id = await previsionar();
    const txId = Number(await registrarTransaccion(gasto()));
    await bovedaDB.previsiones.delete(id);
    await borrarTransaccion(txId);
    assert.equal((await bovedaDB.transacciones.get(txId))?.eliminado, true);
  });
});
