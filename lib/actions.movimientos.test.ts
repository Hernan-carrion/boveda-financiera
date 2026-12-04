import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DOLARES, EFECTIVO, MP, ponerSaldo, reiniciarBase, saldo } from "./test-support/baseLimpia";
import { bovedaDB } from "./db";
import { procesarTextoGasto, type ResultadoGasto } from "./categorizer";
import {
  actualizarTransaccion,
  borrarTransaccion,
  marcarReintegrado,
  registrarTransaccion,
  reiniciarMovimientos,
  transaccionesToCSV,
} from "./actions";

beforeEach(reiniciarBase);

const gasto = (extra: Partial<ResultadoGasto> = {}): ResultadoGasto => ({
  monto: 1000,
  moneda: "ARS",
  cuenta: "Mercado Pago",
  tipo: "egreso",
  categoria: "Comida",
  descripcion: "super",
  textoOriginal: "super 1000",
  reintegrable: false,
  ...extra,
});

describe("registrarTransaccion", () => {
  test("un egreso resta del saldo de la cuenta y crea el movimiento", async () => {
    await ponerSaldo(MP, 5000);
    const id = Number(await registrarTransaccion(gasto()));
    assert.equal(await saldo(MP), 4000);
    const t = await bovedaDB.transacciones.get(id);
    assert.deepEqual(
      [t?.cuenta_id, t?.tipo, t?.monto, t?.moneda, t?.categoria, t?.descripcion],
      [MP, "egreso", 1000, "ARS", "Comida", "super"],
    );
    assert.ok(t && Date.now() - new Date(t.fecha).getTime() < 5000, "la fecha es la de ahora");
  });

  test("ingresos y devoluciones suman; préstamos restan", async () => {
    await registrarTransaccion(gasto({ tipo: "ingreso", monto: 800 }));
    assert.equal(await saldo(MP), 800);
    await registrarTransaccion(gasto({ tipo: "devolucion", monto: 200 }));
    assert.equal(await saldo(MP), 1000);
    await registrarTransaccion(gasto({ tipo: "prestamo", monto: 300 }));
    assert.equal(await saldo(MP), 700);
  });

  test("un monto negativo se toma como su valor absoluto", async () => {
    await ponerSaldo(MP, 5000);
    const id = Number(await registrarTransaccion(gasto({ monto: -1000 })));
    assert.equal(await saldo(MP), 4000);
    assert.equal((await bovedaDB.transacciones.get(id))?.monto, 1000);
  });

  test("si la cuenta nombrada no existe usa la primera de esa moneda", async () => {
    await registrarTransaccion(gasto({ cuenta: "Cuenta que no existe", moneda: "USD", monto: 50 }));
    assert.equal(await saldo(DOLARES), -50);
    assert.equal(await saldo(MP), 0);
  });

  test("sin ninguna cuenta disponible falla y no guarda nada", async () => {
    await bovedaDB.cuentas.delete(DOLARES);
    await assert.rejects(
      registrarTransaccion(gasto({ cuenta: "x", moneda: "USD" })),
      /No hay una cuenta disponible/,
    );
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });

  test("un gasto reintegrable se guarda con las marcas; uno común no las lleva", async () => {
    const a = Number(await registrarTransaccion(gasto({ reintegrable: true })));
    const b = Number(await registrarTransaccion(gasto()));
    const ta = await bovedaDB.transacciones.get(a);
    const tb = await bovedaDB.transacciones.get(b);
    assert.deepEqual([ta?.reintegrable, ta?.reintegrado], [true, false]);
    assert.equal(tb?.reintegrable, undefined);
  });

  test("de punta a punta: una frase escrita rápido termina en la cuenta correcta", async () => {
    await ponerSaldo(MP, 10000);
    await registrarTransaccion(procesarTextoGasto("cargue 5000 de nafta en la ypf con mp"));
    assert.equal(await saldo(MP), 5000);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.deepEqual([t.categoria, t.tipo, t.monto], ["Vehículo", "egreso", 5000]);
  });

  test("cada movimiento nuevo recibe un id único y last_updated", async () => {
    const a = Number(await registrarTransaccion(gasto()));
    const b = Number(await registrarTransaccion(gasto()));
    assert.notEqual(a, b);
    assert.ok(a > 1e12 && b > 1e12, "ids basados en el tiempo, no autoincrementales");
    assert.ok((await bovedaDB.transacciones.get(a))?.last_updated);
  });
});

describe("marcarReintegrado", () => {
  test("genera el ingreso 'Reintegros' y el saldo vuelve a donde estaba", async () => {
    await ponerSaldo(MP, 10000);
    const id = Number(await registrarTransaccion(gasto({ monto: 3000, reintegrable: true, descripcion: "farmacia" })));
    assert.equal(await saldo(MP), 7000);

    await marcarReintegrado(id);

    assert.equal(await saldo(MP), 10000);
    assert.equal((await bovedaDB.transacciones.get(id))?.reintegrado, true);
    const ingreso = await bovedaDB.transacciones.filter((t) => t.categoria === "Reintegros").first();
    assert.deepEqual(
      [ingreso?.tipo, ingreso?.monto, ingreso?.moneda, ingreso?.cuenta_id, ingreso?.descripcion],
      ["ingreso", 3000, "ARS", MP, "Reintegro: farmacia"],
    );
  });

  test("es idempotente: marcarlo dos veces no suma dos veces", async () => {
    const id = Number(await registrarTransaccion(gasto({ reintegrable: true })));
    await marcarReintegrado(id);
    await marcarReintegrado(id);
    assert.equal(await saldo(MP), 0);
    assert.equal(await bovedaDB.transacciones.filter((t) => t.categoria === "Reintegros").count(), 1);
  });

  test("un gasto no reintegrable o eliminado se ignora; uno inexistente falla", async () => {
    const comun = Number(await registrarTransaccion(gasto()));
    await marcarReintegrado(comun);
    assert.equal(await saldo(MP), -1000);

    const borrado = Number(await registrarTransaccion(gasto({ reintegrable: true })));
    await borrarTransaccion(borrado);
    const antes = await saldo(MP);
    await marcarReintegrado(borrado);
    assert.equal(await saldo(MP), antes);

    await assert.rejects(marcarReintegrado(999999), /inexistente/);
  });
});

describe("actualizarTransaccion", () => {
  test("cambiar el monto ajusta el saldo por la diferencia", async () => {
    await ponerSaldo(MP, 10000);
    const id = Number(await registrarTransaccion(gasto({ monto: 1000 })));
    await actualizarTransaccion(id, { monto: 1500 });
    assert.equal(await saldo(MP), 8500);
    assert.equal((await bovedaDB.transacciones.get(id))?.monto, 1500);
  });

  test("cambiar de egreso a ingreso invierte el efecto sobre el saldo", async () => {
    await ponerSaldo(MP, 10000);
    const id = Number(await registrarTransaccion(gasto({ monto: 1000 })));
    await actualizarTransaccion(id, { tipo: "ingreso" });
    assert.equal(await saldo(MP), 11000);
  });

  test("mover el movimiento a otra cuenta devuelve la plata a la vieja y la saca de la nueva", async () => {
    await ponerSaldo(MP, 10000);
    await ponerSaldo(EFECTIVO, 500);
    const id = Number(await registrarTransaccion(gasto({ monto: 1000 })));
    await actualizarTransaccion(id, { cuenta_id: EFECTIVO });
    assert.equal(await saldo(MP), 10000);
    assert.equal(await saldo(EFECTIVO), -500);
  });

  test("los campos que no se mandan se conservan", async () => {
    const id = Number(await registrarTransaccion(gasto({ descripcion: "original", categoria: "Hogar" })));
    await actualizarTransaccion(id, { descripcion: "nueva" });
    const t = await bovedaDB.transacciones.get(id);
    assert.deepEqual([t?.descripcion, t?.categoria, t?.monto, t?.tipo], ["nueva", "Hogar", 1000, "egreso"]);
  });

  test("un monto negativo se guarda en valor absoluto", async () => {
    const id = Number(await registrarTransaccion(gasto({ monto: 1000 })));
    await actualizarTransaccion(id, { monto: -400 });
    assert.equal((await bovedaDB.transacciones.get(id))?.monto, 400);
    assert.equal(await saldo(MP), -400);
  });

  test("si la cuenta nueva no existe falla y el saldo de la vieja queda intacto (se deshace todo)", async () => {
    await ponerSaldo(MP, 10000);
    const id = Number(await registrarTransaccion(gasto({ monto: 1000 })));
    await assert.rejects(actualizarTransaccion(id, { cuenta_id: 999 }), /Cuenta inexistente/);
    assert.equal(await saldo(MP), 9000);
    assert.equal((await bovedaDB.transacciones.get(id))?.cuenta_id, MP);
  });

  test("un movimiento inexistente falla", async () => {
    await assert.rejects(actualizarTransaccion(123, { monto: 1 }), /inexistente/);
  });
});

describe("borrarTransaccion", () => {
  test("revierte el saldo y deja la fila con borrado lógico", async () => {
    await ponerSaldo(MP, 10000);
    const id = Number(await registrarTransaccion(gasto({ monto: 1000 })));
    await borrarTransaccion(id);
    assert.equal(await saldo(MP), 10000);
    assert.equal((await bovedaDB.transacciones.get(id))?.eliminado, true);
    assert.equal(await bovedaDB.transacciones.count(), 1, "la fila sigue existiendo (la sync no propaga borrados físicos)");
  });

  test("borrar dos veces no revierte dos veces", async () => {
    const id = Number(await registrarTransaccion(gasto({ monto: 1000 })));
    await borrarTransaccion(id);
    await borrarTransaccion(id);
    assert.equal(await saldo(MP), 0);
  });

  test("borrar un ingreso resta del saldo", async () => {
    const id = Number(await registrarTransaccion(gasto({ tipo: "ingreso", monto: 700 })));
    await borrarTransaccion(id);
    assert.equal(await saldo(MP), 0);
  });

  test("un id inexistente no hace nada", async () => {
    await borrarTransaccion(424242);
    assert.equal(await saldo(MP), 0);
  });
});

describe("reiniciarMovimientos", () => {
  test("marca todos como eliminados sin tocar ningún saldo", async () => {
    await ponerSaldo(MP, 10000);
    await registrarTransaccion(gasto({ monto: 1000 }));
    await registrarTransaccion(gasto({ monto: 500 }));
    await reiniciarMovimientos();
    assert.equal(await saldo(MP), 8500);
    assert.equal(await bovedaDB.transacciones.filter((t) => !t.eliminado).count(), 0);
    assert.equal(await bovedaDB.transacciones.count(), 2);
  });
});

describe("transaccionesToCSV", () => {
  test("sólo la cabecera cuando no hay movimientos", async () => {
    assert.equal(
      await transaccionesToCSV(),
      "id,fecha,tipo,categoria,descripcion,monto,moneda,cuenta,reintegrable,reintegrado",
    );
  });

  test("una fila por movimiento activo, con el nombre de la cuenta y sí/no", async () => {
    await registrarTransaccion(gasto({ reintegrable: true, descripcion: "farmacia" }));
    const eliminado = Number(await registrarTransaccion(gasto({ descripcion: "borrado" })));
    await borrarTransaccion(eliminado);

    const lineas = (await transaccionesToCSV()).split("\n");
    assert.equal(lineas.length, 2);
    const campos = lineas[1].split(",");
    assert.deepEqual(campos.slice(2, 10), ["egreso", "Comida", "farmacia", "1000", "ARS", "Mercado Pago", "sí", "no"]);
  });

  test("escapa comas, comillas y saltos de línea", async () => {
    await registrarTransaccion(gasto({ descripcion: 'pan, "casero"\nfresco' }));
    const csv = await transaccionesToCSV();
    assert.ok(csv.includes('"pan, ""casero""\nfresco"'), csv);
  });

  test("ordena por fecha ascendente", async () => {
    const a = Number(await registrarTransaccion(gasto({ descripcion: "segundo" })));
    const b = Number(await registrarTransaccion(gasto({ descripcion: "primero" })));
    await bovedaDB.transacciones.update(a, { fecha: new Date(2026, 5, 2).toISOString() });
    await bovedaDB.transacciones.update(b, { fecha: new Date(2026, 5, 1).toISOString() });
    const filas = (await transaccionesToCSV()).split("\n").slice(1);
    assert.match(filas[0], /primero/);
    assert.match(filas[1], /segundo/);
  });
});
