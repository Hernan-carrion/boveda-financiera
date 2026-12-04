import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DOLARES, EFECTIVO, MP, ponerSaldo, reiniciarBase, saldo, totalMoneda } from "./test-support/baseLimpia";
import { bovedaDB } from "./db";
import {
  actualizarPrestamo,
  borrarInversion,
  cerrarInversion,
  deshacerDevolucionPrestamo,
  registrarCambioDivisa,
  registrarCompraDolares,
  registrarDevolucionPrestamo,
  registrarPrestamo,
} from "./actions";
import { leerInversiones } from "./inversiones";

beforeEach(reiniciarBase);

const prestar = async (extra: Partial<Parameters<typeof registrarPrestamo>[0]> = {}) =>
  Number(
    await registrarPrestamo({
      persona: "Juan",
      tipo: "otorgado",
      monto: 10000,
      moneda: "ARS",
      cuenta_id: MP,
      ...extra,
    }),
  );

describe("registrarPrestamo", () => {
  test("otorgado: sale plata de la cuenta y queda un movimiento 'prestamo'", async () => {
    await ponerSaldo(MP, 50000);
    const id = await prestar();
    assert.equal(await saldo(MP), 40000);
    const p = await bovedaDB.prestamos.get(id);
    assert.deepEqual([p?.persona, p?.tipo, p?.monto, p?.estado], ["Juan", "otorgado", 10000, "abierto"]);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.deepEqual([t.tipo, t.categoria, t.descripcion, t.monto], ["prestamo", "Préstamos", "Préstamo a Juan", 10000]);
  });

  test("recibido: entra plata y el movimiento es un ingreso", async () => {
    await prestar({ tipo: "recibido", persona: "Ana" });
    assert.equal(await saldo(MP), 10000);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.deepEqual([t.tipo, t.descripcion], ["ingreso", "Préstamo recibido de Ana"]);
  });

  test("guarda la cotización de origen sólo si es mayor a 0", async () => {
    const a = await prestar({ moneda: "USD", cuenta_id: DOLARES, cotizacion_origen: 1200 });
    const b = await prestar({ moneda: "USD", cuenta_id: DOLARES, cotizacion_origen: 0 });
    const c = await prestar({ moneda: "USD", cuenta_id: DOLARES });
    assert.equal((await bovedaDB.prestamos.get(a))?.cotizacion_origen, 1200);
    assert.equal((await bovedaDB.prestamos.get(b))?.cotizacion_origen, undefined);
    assert.equal((await bovedaDB.prestamos.get(c))?.cotizacion_origen, undefined);
  });

  test("una cuenta inexistente falla y no deja ni préstamo ni movimiento", async () => {
    await assert.rejects(prestar({ cuenta_id: 999 }), /Cuenta inexistente/);
    assert.equal(await bovedaDB.prestamos.count(), 0);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });
});

describe("registrarDevolucionPrestamo", () => {
  test("una devolución parcial deja el préstamo abierto y suma a la cuenta (otorgado)", async () => {
    const id = await prestar();
    await registrarDevolucionPrestamo(id, MP, 4000);
    const p = await bovedaDB.prestamos.get(id);
    assert.deepEqual([p?.estado, p?.devoluciones?.length, p?.fecha_devolucion], ["abierto", 1, null]);
    assert.equal(await saldo(MP), -10000 + 4000);
    const dev = await bovedaDB.transacciones.filter((t) => t.tipo === "devolucion").first();
    assert.deepEqual([dev?.monto, dev?.descripcion], [4000, "Juan devolvió el préstamo"]);
  });

  test("devolver todo lo restante lo salda, con fecha y cotización de cierre", async () => {
    const id = await prestar({ moneda: "USD", cuenta_id: DOLARES, monto: 100, cotizacion_origen: 1000 });
    await registrarDevolucionPrestamo(id, DOLARES, 40, 1100);
    await registrarDevolucionPrestamo(id, DOLARES, 60, 1300);
    const p = await bovedaDB.prestamos.get(id);
    assert.equal(p?.estado, "devuelto");
    assert.ok(p?.fecha_devolucion);
    assert.equal(p?.cotizacion_cierre, 1300);
    assert.equal(await saldo(DOLARES), 0, "prestó 100 y le devolvieron 100");
  });

  test("recibido: la devolución SALE de la cuenta, como egreso", async () => {
    const id = await prestar({ tipo: "recibido", persona: "Ana" });
    await registrarDevolucionPrestamo(id, MP, 10000);
    assert.equal(await saldo(MP), 0);
    const egreso = await bovedaDB.transacciones.filter((t) => t.tipo === "egreso").first();
    assert.equal(egreso?.descripcion, "Devolución a Ana");
  });

  test("no deja devolver más de lo que resta y no mueve nada", async () => {
    const id = await prestar();
    await registrarDevolucionPrestamo(id, MP, 4000);
    const antes = await saldo(MP);
    await assert.rejects(registrarDevolucionPrestamo(id, MP, 6001), /Solo resta devolver/);
    assert.equal(await saldo(MP), antes);
    assert.equal((await bovedaDB.prestamos.get(id))?.devoluciones?.length, 1);
  });

  test("tolera medio centavo de diferencia al saldar", async () => {
    const id = await prestar({ monto: 100 });
    await registrarDevolucionPrestamo(id, MP, 100.004);
    assert.equal((await bovedaDB.prestamos.get(id))?.estado, "devuelto");
  });

  test("una cuenta de otra moneda se rechaza (no resta US$ como si fueran pesos)", async () => {
    const id = await prestar({ moneda: "USD", cuenta_id: DOLARES, monto: 100 });
    const antes = await saldo(EFECTIVO);
    await assert.rejects(registrarDevolucionPrestamo(id, EFECTIVO, 50), /cuenta en ARS y el préstamo es en USD/);
    assert.equal(await saldo(EFECTIVO), antes);
    assert.equal((await bovedaDB.prestamos.get(id))?.devoluciones, undefined);
  });

  test("sin cuenta (null) registra la devolución sin mover plata ni crear movimientos", async () => {
    const id = await prestar();
    const movs = await bovedaDB.transacciones.count();
    const antes = await saldo(MP);
    await registrarDevolucionPrestamo(id, null, 10000, undefined, "  pagó con la tarjeta  ");
    assert.equal(await saldo(MP), antes);
    assert.equal(await bovedaDB.transacciones.count(), movs);
    const p = await bovedaDB.prestamos.get(id);
    assert.equal(p?.estado, "devuelto");
    assert.equal(p?.devoluciones?.[0].nota, "pagó con la tarjeta");
    assert.equal(p?.devoluciones?.[0].cuenta_id, undefined);
  });

  test("valida el monto, el préstamo y la cuenta", async () => {
    const id = await prestar();
    await assert.rejects(registrarDevolucionPrestamo(id, MP, 0), /mayor a 0/);
    await assert.rejects(registrarDevolucionPrestamo(id, MP, -5), /mayor a 0/);
    await assert.rejects(registrarDevolucionPrestamo(999, MP, 5), /Préstamo inexistente/);
    await assert.rejects(registrarDevolucionPrestamo(id, 999, 5), /Cuenta inexistente/);
  });
});

describe("actualizarPrestamo", () => {
  const cambios = (extra = {}) => ({
    persona: "Juan",
    monto: 10000,
    cotizacion_origen: null,
    fecha_prestamo: "2026-12-01T12:00:00.000Z",
    ...extra,
  });

  test("cambia persona, monto, cotización y fecha sin tocar saldos ni movimientos", async () => {
    const id = await prestar();
    const saldoAntes = await saldo(MP);
    await actualizarPrestamo(id, cambios({ persona: "  Juancho ", monto: 12000, cotizacion_origen: 1500 }));
    const p = await bovedaDB.prestamos.get(id);
    assert.deepEqual([p?.persona, p?.monto, p?.cotizacion_origen], ["Juancho", 12000, 1500]);
    assert.equal(await saldo(MP), saldoAntes);
    assert.equal(await bovedaDB.transacciones.count(), 1);
  });

  test("una cotización 0 o null la borra", async () => {
    const id = await prestar({ cotizacion_origen: 1000 });
    await actualizarPrestamo(id, cambios({ cotizacion_origen: 0 }));
    assert.equal((await bovedaDB.prestamos.get(id))?.cotizacion_origen, null);
  });

  test("no deja bajar el monto por debajo de lo ya devuelto", async () => {
    const id = await prestar();
    await registrarDevolucionPrestamo(id, MP, 6000);
    await assert.rejects(actualizarPrestamo(id, cambios({ monto: 5000 })), /no puede ser menor a lo ya devuelto/);
    assert.equal((await bovedaDB.prestamos.get(id))?.monto, 10000);
  });

  test("bajar el monto hasta lo devuelto lo salda; subirlo de un saldado lo reabre", async () => {
    const id = await prestar();
    await registrarDevolucionPrestamo(id, MP, 6000);
    await actualizarPrestamo(id, cambios({ monto: 6000 }));
    assert.equal((await bovedaDB.prestamos.get(id))?.estado, "devuelto");
    await actualizarPrestamo(id, cambios({ monto: 8000 }));
    const p = await bovedaDB.prestamos.get(id);
    assert.deepEqual([p?.estado, p?.fecha_devolucion, p?.cotizacion_cierre], ["abierto", null, null]);
  });

  test("un préstamo viejo 'devuelto' sin historial conserva cuánto se había devuelto", async () => {
    const id = await prestar();
    await bovedaDB.prestamos.update(id, { estado: "devuelto", devoluciones: undefined, cotizacion_cierre: 1100 });
    await actualizarPrestamo(id, cambios({ monto: 10000 }));
    const p = await bovedaDB.prestamos.get(id);
    assert.equal(p?.devoluciones?.length, 1);
    assert.equal(p?.devoluciones?.[0].monto, 10000);
    assert.equal(p?.estado, "devuelto");
    await assert.rejects(actualizarPrestamo(id, cambios({ monto: 9000 })), /no puede ser menor/);
  });

  test("valida persona, monto y existencia", async () => {
    const id = await prestar();
    await assert.rejects(actualizarPrestamo(id, cambios({ persona: "  " })), /nombre de la persona/);
    await assert.rejects(actualizarPrestamo(id, cambios({ monto: 0 })), /mayor a 0/);
    await assert.rejects(actualizarPrestamo(999, cambios()), /inexistente/);
  });
});

describe("deshacerDevolucionPrestamo", () => {
  test("revierte el movimiento y el saldo, saca la devolución del historial y reabre el préstamo", async () => {
    const id = await prestar();
    await registrarDevolucionPrestamo(id, MP, 10000);
    assert.equal((await bovedaDB.prestamos.get(id))?.estado, "devuelto");

    await deshacerDevolucionPrestamo(id, 0);

    const p = await bovedaDB.prestamos.get(id);
    assert.deepEqual([p?.estado, p?.devoluciones?.length, p?.fecha_devolucion, p?.cotizacion_cierre], ["abierto", 0, null, null]);
    assert.equal(await saldo(MP), -10000, "queda como recién prestado");
    const dev = await bovedaDB.transacciones.filter((t) => t.tipo === "devolucion").first();
    assert.equal(dev?.eliminado, true);
  });

  test("deshacer una devolución sin cuenta no toca saldos", async () => {
    const id = await prestar();
    await registrarDevolucionPrestamo(id, null, 4000);
    const antes = await saldo(MP);
    await deshacerDevolucionPrestamo(id, 0);
    assert.equal(await saldo(MP), antes);
  });

  test("deshace sólo la devolución elegida", async () => {
    const id = await prestar();
    await registrarDevolucionPrestamo(id, MP, 3000);
    await registrarDevolucionPrestamo(id, MP, 2000);
    await deshacerDevolucionPrestamo(id, 0);
    const p = await bovedaDB.prestamos.get(id);
    assert.deepEqual(p?.devoluciones?.map((d) => d.monto), [2000]);
  });

  test("un índice inexistente falla", async () => {
    const id = await prestar();
    await assert.rejects(deshacerDevolucionPrestamo(id, 3), /Devolución inexistente/);
    await assert.rejects(deshacerDevolucionPrestamo(999, 0), /Devolución inexistente/);
  });
});

describe("registrarCambioDivisa", () => {
  test("comprar USD: sale el monto en pesos, entra el equivalente en dólares y se registra la inversión", async () => {
    await ponerSaldo(MP, 1200000);
    const r = await registrarCambioDivisa({
      cuenta_origen_id: MP,
      cuenta_destino_id: DOLARES,
      monto_origen: 1200000,
      cotizacion: 1200,
    });
    assert.equal(r.montoDestino, 1000);
    assert.equal(await saldo(MP), 0);
    assert.equal(await saldo(DOLARES), 1000);

    const [inv] = await bovedaDB.inversiones.toArray();
    assert.deepEqual(
      [inv.capital_inicial, inv.moneda, inv.cotizacion_compra, inv.costo_ars, inv.estado],
      [1000, "USD", 1200, 1200000, "activa"],
    );
  });

  test("deja dos movimientos 'Cambio de divisa', uno por pata, con la misma fecha", async () => {
    await ponerSaldo(MP, 1200);
    await registrarCambioDivisa({ cuenta_origen_id: MP, cuenta_destino_id: DOLARES, monto_origen: 1200, cotizacion: 1200 });
    const txs = await bovedaDB.transacciones.toArray();
    assert.equal(txs.length, 2);
    assert.ok(txs.every((t) => t.categoria === "Cambio de divisa"));
    const egreso = txs.find((t) => t.tipo === "egreso");
    const ingreso = txs.find((t) => t.tipo === "ingreso");
    assert.deepEqual([egreso?.moneda, egreso?.monto, ingreso?.moneda, ingreso?.monto], ["ARS", 1200, "USD", 1]);
    assert.equal(egreso?.fecha, ingreso?.fecha);
    assert.match(egreso?.descripcion ?? "", /^Compra de USD a \$1200/);
  });

  test("vender USD: sale el dólar, entran pesos y no se crea inversión", async () => {
    await ponerSaldo(DOLARES, 100);
    const r = await registrarCambioDivisa({
      cuenta_origen_id: DOLARES,
      cuenta_destino_id: MP,
      monto_origen: 40,
      cotizacion: 1250,
    });
    assert.equal(r.montoDestino, 50000);
    assert.equal(await saldo(DOLARES), 60);
    assert.equal(await saldo(MP), 50000);
    assert.equal(await bovedaDB.inversiones.count(), 0);
    const [t] = await bovedaDB.transacciones.toArray();
    assert.match(t.descripcion, /^Venta de USD/);
  });

  test("redondea el monto destino a centavos", async () => {
    await ponerSaldo(MP, 1000);
    const r = await registrarCambioDivisa({ cuenta_origen_id: MP, cuenta_destino_id: DOLARES, monto_origen: 1000, cotizacion: 1234 });
    assert.equal(r.montoDestino, 0.81);
  });

  test("valida: cuentas distintas, de monedas distintas, monto y cotización positivos, y que existan", async () => {
    const base = { cuenta_origen_id: MP, cuenta_destino_id: DOLARES, monto_origen: 100, cotizacion: 1000 };
    await assert.rejects(registrarCambioDivisa({ ...base, cuenta_destino_id: MP }), /dos cuentas distintas/);
    await assert.rejects(registrarCambioDivisa({ ...base, cuenta_destino_id: EFECTIVO }), /una cuenta en ARS y otra en USD/);
    await assert.rejects(registrarCambioDivisa({ ...base, monto_origen: 0 }), /monto/);
    await assert.rejects(registrarCambioDivisa({ ...base, cotizacion: 0 }), /cotización/);
    await assert.rejects(registrarCambioDivisa({ ...base, cuenta_origen_id: 999 }), /origen inexistente/);
    await assert.rejects(registrarCambioDivisa({ ...base, cuenta_destino_id: 999 }), /destino inexistente/);
  });

  test("ninguna validación fallida mueve plata ni deja movimientos", async () => {
    await ponerSaldo(MP, 5000);
    await assert.rejects(registrarCambioDivisa({ cuenta_origen_id: MP, cuenta_destino_id: EFECTIVO, monto_origen: 100, cotizacion: 1000 }));
    assert.equal(await totalMoneda("ARS"), 5000);
    assert.equal(await bovedaDB.transacciones.count(), 0);
  });
});

describe("inversiones", () => {
  test("registrarCompraDolares calcula el costo en pesos y arranca activa", async () => {
    const id = Number(await registrarCompraDolares({ tipo: "MEP", capitalUsd: 200, cotizacionCompra: 1100 }));
    const i = await bovedaDB.inversiones.get(id);
    assert.deepEqual(
      [i?.nombre, i?.capital_inicial, i?.moneda, i?.costo_ars, i?.estado],
      ["Compra USD MEP", 200, "USD", 220000, "activa"],
    );
  });

  test("usa el nombre indicado y rechaza datos incompletos", async () => {
    const id = Number(await registrarCompraDolares({ tipo: "Blue", capitalUsd: 1, cotizacionCompra: 1, nombre: "  Ahorro  " }));
    assert.equal((await bovedaDB.inversiones.get(id))?.nombre, "Ahorro");
    await assert.rejects(registrarCompraDolares({ tipo: "x", capitalUsd: 0, cotizacionCompra: 1000 }), /obligatorios/);
    await assert.rejects(registrarCompraDolares({ tipo: "x", capitalUsd: 10, cotizacionCompra: 0 }), /obligatorios/);
  });

  test("cerrarInversion la marca cerrada", async () => {
    const id = Number(await registrarCompraDolares({ tipo: "MEP", capitalUsd: 10, cotizacionCompra: 1000 }));
    await cerrarInversion(id);
    assert.equal((await bovedaDB.inversiones.get(id))?.estado, "cerrada");
  });

  // `inversiones` se sincroniza con upsert: un borrado físico no llega a la nube
  // y el próximo pull resucita la fila (regla del proyecto: nunca borrar filas
  // sincronizadas). Por eso el borrado es lógico (`eliminado`).
  describe("borrarInversion", () => {
    const comprar = async (capitalUsd = 10) =>
      Number(await registrarCompraDolares({ tipo: "MEP", capitalUsd, cotizacionCompra: 1000 }));

    test("no borra físicamente la fila: la marca eliminada", async () => {
      const id = await comprar();
      await borrarInversion(id);
      assert.equal(await bovedaDB.inversiones.count(), 1);
      assert.equal((await bovedaDB.inversiones.get(id))?.eliminado, true);
    });

    test("renueva last_updated para que el borrado le gane a la copia de la nube", async () => {
      const id = await comprar();
      const antes = (await bovedaDB.inversiones.get(id))?.last_updated;
      await new Promise((r) => setTimeout(r, 5));
      await borrarInversion(id);
      const despues = (await bovedaDB.inversiones.get(id))?.last_updated;
      assert.ok(antes && despues && despues > antes);
    });

    test("un id inexistente no hace nada ni crea filas", async () => {
      await borrarInversion(31337);
      assert.equal(await bovedaDB.inversiones.count(), 0);
    });

    test("borrar dos veces no falla", async () => {
      const id = await comprar();
      await borrarInversion(id);
      await borrarInversion(id);
      assert.equal((await bovedaDB.inversiones.get(id))?.eliminado, true);
    });
  });

  describe("leerInversiones", () => {
    test("devuelve las inversiones, la más nueva primero, sin las eliminadas", async () => {
      const a = Number(await registrarCompraDolares({ tipo: "MEP", capitalUsd: 10, cotizacionCompra: 1000 }));
      const b = Number(await registrarCompraDolares({ tipo: "Blue", capitalUsd: 20, cotizacionCompra: 1100 }));
      const c = Number(await registrarCompraDolares({ tipo: "CCL", capitalUsd: 30, cotizacionCompra: 1200 }));
      await borrarInversion(b);
      assert.deepEqual((await leerInversiones()).map((i) => i.id), [c, a]);
    });

    test("sin inversiones devuelve una lista vacía", async () => {
      assert.deepEqual(await leerInversiones(), []);
    });
  });
});
