import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { bovedaDB, onEscrituraLocal } from "./db";
import { NubeFalsa, type Fila } from "./test-support/nubeFalsa";
import { vaciarLocalStorage } from "./test-support/entorno";
import { __usarSupabaseDePrueba, pullFromCloud, pushToCloud } from "./syncService";
import { borrarPrevision, crearPrevision } from "./previsionesActions";

/**
 * Tests del motor de sync de punta a punta: la base real (Dexie con sus
 * hooks, sobre IndexedDB en memoria) y el `syncService` real contra una nube
 * falsa. Los timestamps de las filas "de la nube" se eligen lejos en el
 * pasado/futuro para no depender del reloj.
 */

const EPOCA = "1970-01-01T00:00:00.000Z";
const VIEJO = "2000-01-01T00:00:00.000Z";
const FUTURO = "2099-01-01T00:00:00.000Z";
const esperar = (ms = 25) => new Promise((r) => setTimeout(r, ms));

let nube: NubeFalsa;

beforeEach(async () => {
  vaciarLocalStorage();
  await bovedaDB.delete();
  await bovedaDB.open();
  nube = new NubeFalsa();
  __usarSupabaseDePrueba(nube);
});

/** Las 3 cuentas por defecto tal como las tendría la nube, con Mercado Pago a `saldoMP`. */
const cuentasNube = (saldoMP: number, sello: string): Fila[] => [
  { id: 1, nombre: "Efectivo Pesos", tipo: "efectivo", moneda: "ARS", saldo: 0, last_updated: EPOCA },
  { id: 2, nombre: "Mercado Pago", tipo: "digital", moneda: "ARS", saldo: saldoMP, last_updated: sello },
  { id: 3, nombre: "Efectivo Dólares", tipo: "efectivo", moneda: "USD", saldo: 0, last_updated: EPOCA },
];

const gasto = (monto: number) => ({
  cuenta_id: 2,
  tipo: "egreso" as const,
  monto,
  moneda: "ARS" as const,
  categoria: "Sin categoría",
  descripcion: `gasto ${monto}`,
  fecha: new Date().toISOString(),
});

const agregar = async (datos: Omit<ReturnType<typeof gasto>, "tipo"> & { tipo: "ingreso" | "egreso" }): Promise<number> => Number(await bovedaDB.transacciones.add(datos));

const saldoLocalMP = async () => (await bovedaDB.cuentas.get(2))?.saldo;

describe("escrituras locales (hooks de la base)", () => {
  test("una fila nueva recibe last_updated y un id único entre dispositivos", async () => {
    const id = await agregar(gasto(100));
    const fila = await bovedaDB.transacciones.get(id);
    assert.ok(id > 1e12, `id esperado grande, fue ${id}`);
    assert.ok(fila?.last_updated && fila.last_updated > "2026-01-01", "debe tener last_updated");
  });

  test("cambiar un saldo sella last_updated (antes no pasaba)", async () => {
    const antes = (await bovedaDB.cuentas.get(2))?.last_updated;
    assert.equal(antes, EPOCA);
    await bovedaDB.cuentas.update(2, { saldo: 500 });
    const despues = (await bovedaDB.cuentas.get(2))?.last_updated;
    assert.ok(despues && despues > "2026-01-01");
  });

  test("las cuentas por defecto tienen ids 1-3 y sello de época", async () => {
    const cuentas = await bovedaDB.cuentas.orderBy("id").toArray();
    assert.deepEqual(cuentas.map((c) => [c.id, c.last_updated]), [
      [1, EPOCA],
      [2, EPOCA],
      [3, EPOCA],
    ]);
  });

  test("dos filas creadas seguidas no repiten id", async () => {
    const ids = new Set<number>();
    for (let i = 0; i < 50; i++) ids.add(await agregar(gasto(i + 1)));
    assert.equal(ids.size, 50);
  });
});

describe("push", () => {
  test("sube lo nuevo y un segundo push no vuelve a subir nada", async () => {
    await bovedaDB.transacciones.add(gasto(100));
    await bovedaDB.transacciones.add(gasto(200));

    const r1 = await pushToCloud();
    assert.ok(r1.ok, r1.detail);
    assert.equal(nube.filas("transacciones").length, 2);

    const antes = nube.upsertsEn("transacciones");
    const r2 = await pushToCloud();
    assert.ok(r2.ok);
    assert.equal(nube.upsertsEn("transacciones"), antes, "no debería haber subido nada");
  });

  test("una fila vieja del dispositivo no pisa a una más nueva de la nube", async () => {
    nube.sembrar("transacciones", [{ id: 500, descripcion: "versión nueva", last_updated: FUTURO }]);
    await bovedaDB.transacciones.put({ ...gasto(1), id: 500, descripcion: "versión vieja", last_updated: VIEJO });

    await pushToCloud();
    assert.equal(nube.fila("transacciones", 500)?.descripcion, "versión nueva");
  });

  test("una fila más nueva del dispositivo sí pisa a la de la nube", async () => {
    nube.sembrar("transacciones", [{ id: 500, descripcion: "de la nube", last_updated: VIEJO }]);
    await bovedaDB.transacciones.put({ ...gasto(1), id: 500, descripcion: "editada acá", last_updated: FUTURO });

    await pushToCloud();
    assert.equal(nube.fila("transacciones", 500)?.descripcion, "editada acá");
  });

  test("un dispositivo nuevo (cuentas por defecto) no pisa las cuentas reales de la nube", async () => {
    nube.sembrar("cuentas", cuentasNube(25388, "2026-10-13T10:00:00.000Z"));
    await pushToCloud(); // aunque haga push antes de bajar nada
    assert.equal(nube.fila("cuentas", 2)?.saldo, 25388);
  });

  test("si la nube no responde, no se pierde nada local y se informa", async () => {
    await bovedaDB.transacciones.add(gasto(100));
    nube.falloDeRed = true;
    const r = await pushToCloud();
    assert.equal(r.ok, false);
    assert.equal(await bovedaDB.transacciones.count(), 1);
    nube.falloDeRed = false;
    assert.ok((await pushToCloud()).ok);
    assert.equal(nube.filas("transacciones").length, 1, "al volver la red se sube");
  });

  test("una fila rechazada por la nube no frena a las demás de la tabla", async () => {
    const malo = await agregar({ ...gasto(666), descripcion: "rechazada" });
    await bovedaDB.transacciones.add(gasto(1));
    await bovedaDB.transacciones.add(gasto(2));
    nube.rechazarSi((t, f) => (t === "transacciones" && f.id === malo ? "violación de restricción" : null));

    const r = await pushToCloud();
    assert.equal(r.ok, false);
    assert.match(r.detail ?? "", /violación de restricción/);
    assert.equal(nube.filas("transacciones").length, 2, "las otras dos sí se subieron");
  });
});

describe("pull", () => {
  test("aplica lo más nuevo de la nube conservando su timestamp, y deja lo local más nuevo", async () => {
    await bovedaDB.transacciones.put({ ...gasto(1), id: 10, descripcion: "local viejo", last_updated: VIEJO });
    await bovedaDB.transacciones.put({ ...gasto(2), id: 20, descripcion: "local nuevo", last_updated: FUTURO });
    nube.sembrar("transacciones", [
      { id: 10, descripcion: "nube nueva", last_updated: "2026-10-13T10:00:00.000Z" },
      { id: 20, descripcion: "nube vieja", last_updated: "2026-10-13T10:00:00.000Z" },
      { id: 30, descripcion: "sólo en la nube", last_updated: "2026-10-13T10:00:00.000Z" },
    ]);

    const r = await pullFromCloud();
    assert.ok(r.ok, r.detail);
    const d10 = await bovedaDB.transacciones.get(10);
    assert.equal(d10?.descripcion, "nube nueva");
    assert.equal(d10?.last_updated, "2026-10-13T10:00:00.000Z", "no se re-sella con la hora de hoy");
    assert.equal((await bovedaDB.transacciones.get(20))?.descripcion, "local nuevo");
    assert.equal((await bovedaDB.transacciones.get(30))?.descripcion, "sólo en la nube");
  });

  test("lo que baja la nube NO dispara el auto-push, pero una escritura local sí", async () => {
    let avisos = 0;
    const quitar = onEscrituraLocal(() => void (avisos += 1));
    nube.sembrar("transacciones", [{ id: 30, descripcion: "x", last_updated: "2026-10-13T10:00:00.000Z" }]);

    await pullFromCloud();
    await esperar();
    assert.equal(avisos, 0, "el pull no debe disparar push");

    await bovedaDB.transacciones.add(gasto(5));
    await esperar();
    assert.ok(avisos > 0, "una escritura local sí");
    quitar();
  });

  test("baja más de 1000 filas (la nube pagina)", async () => {
    const filas: Fila[] = Array.from({ length: 2500 }, (_, i) => ({
      id: i + 1,
      cuenta_id: 2,
      tipo: "egreso",
      monto: 1,
      moneda: "ARS",
      categoria: "x",
      descripcion: `m${i}`,
      fecha: "2026-10-01T00:00:00.000Z",
      last_updated: "2026-10-13T10:00:00.000Z",
    }));
    nube.sembrar("transacciones", filas);

    const r = await pullFromCloud();
    assert.ok(r.ok, r.detail);
    assert.equal(await bovedaDB.transacciones.count(), 2500);
  });

  test("pull forzado reemplaza lo local por lo de la nube", async () => {
    await bovedaDB.transacciones.put({ ...gasto(1), id: 10, descripcion: "local más nuevo", last_updated: FUTURO });
    nube.sembrar("transacciones", [{ id: 10, descripcion: "de la nube", last_updated: VIEJO }]);

    await pullFromCloud({ forzar: true });
    assert.equal((await bovedaDB.transacciones.get(10))?.descripcion, "de la nube");
  });

  test("empate de timestamp con contenido distinto lo gana la nube (cuenta con saldo viejo)", async () => {
    await bovedaDB.cuentas.update(2, { saldo: 100, last_updated: "2026-09-11T03:02:46.403Z" });
    nube.sembrar("cuentas", cuentasNube(200, "2026-09-11T03:02:46.403Z"));

    await pullFromCloud();
    assert.equal(await saldoLocalMP(), 200);
  });
});

describe("saldos de cuentas", () => {
  /** Deja local y nube de acuerdo en Mercado Pago = `saldo` (y registra ese saldo como base). */
  async function sincronizadoEn(saldo: number) {
    nube.sembrar("cuentas", cuentasNube(saldo, "2026-10-13T10:00:00.000Z"));
    const r = await pullFromCloud();
    assert.ok(r.ok, r.detail);
    assert.equal(await saldoLocalMP(), saldo);
  }

  test("sólo cambió la nube: el dispositivo toma el saldo nuevo", async () => {
    await sincronizadoEn(100);
    nube.sembrar("cuentas", [{ ...cuentasNube(150, FUTURO)[1] }]);

    await pullFromCloud();
    assert.equal(await saldoLocalMP(), 150);
  });

  test("sólo cambió el dispositivo: sube su saldo", async () => {
    await sincronizadoEn(100);
    await bovedaDB.cuentas.update(2, { saldo: 130 });

    await pushToCloud();
    assert.equal(nube.fila("cuentas", 2)?.saldo, 130);
  });

  test("INCIDENTE REAL: el sueldo cargado en otro dispositivo no se pierde", async () => {
    await sincronizadoEn(25388); // el celu estaba al día: Mercado Pago $25.388

    // Otro dispositivo carga un sueldo de +$37.500 (la nube queda en $62.888).
    nube.sembrar("cuentas", [{ ...cuentasNube(62888, FUTURO)[1] }]);
    nube.sembrar("transacciones", [
      { id: 108, cuenta_id: 2, tipo: "ingreso", monto: 37500, moneda: "ARS", categoria: "Sueldo", descripcion: "Cobro de sueldo", fecha: "2026-10-13T14:17:00.000Z", last_updated: FUTURO },
    ]);

    // El celu, todavía desactualizado, corrige un movimiento (+$1.800) sobre su saldo viejo.
    await bovedaDB.cuentas.update(2, { saldo: 25388 + 1800 });
    const idPropio = await agregar({ ...gasto(1800), tipo: "ingreso", descripcion: "corrección" });

    const r = await pushToCloud();
    assert.ok(r.ok, r.detail);
    assert.equal(r.conflictos, 1);

    // Se conservan los DOS cambios, y los dos movimientos.
    assert.equal(nube.fila("cuentas", 2)?.saldo, 64688);
    assert.equal(await saldoLocalMP(), 64688);
    assert.ok(nube.fila("transacciones", 108), "el sueldo sigue en la nube");
    assert.ok(nube.fila("transacciones", idPropio), "el movimiento del celu también");

    // Y después de bajar lo del otro dispositivo, todo coincide y no hay más para subir.
    await pullFromCloud();
    assert.ok(await bovedaDB.transacciones.get(108), "el celu recibe el sueldo");
    const antes = nube.upsertsEn("cuentas");
    await pushToCloud();
    assert.equal(nube.upsertsEn("cuentas"), antes, "converge: no hay nada nuevo para subir");
    assert.equal(nube.fila("cuentas", 2)?.saldo, 64688);
  });

  test("el mismo conflicto, resuelto durante un pull, también conserva los dos cambios", async () => {
    await sincronizadoEn(25388);
    nube.sembrar("cuentas", [{ ...cuentasNube(62888, FUTURO)[1] }]);
    await bovedaDB.cuentas.update(2, { saldo: 27188 });

    const r = await pullFromCloud();
    assert.equal(r.conflictos, 1);
    assert.equal(await saldoLocalMP(), 64688);

    await pushToCloud();
    assert.equal(nube.fila("cuentas", 2)?.saldo, 64688);
  });

  test("si el push falla justo después de conciliar, al reintentar no se suma dos veces", async () => {
    await sincronizadoEn(25388);
    nube.sembrar("cuentas", [{ ...cuentasNube(62888, FUTURO)[1] }]);
    await bovedaDB.cuentas.update(2, { saldo: 27188 });

    let rechazar = true;
    nube.rechazarSi((t) => (t === "cuentas" && rechazar ? "falló la red" : null));
    const fallido = await pushToCloud();
    assert.equal(fallido.ok, false);
    assert.equal(nube.fila("cuentas", 2)?.saldo, 62888, "la nube sigue igual");

    rechazar = false;
    await pushToCloud();
    assert.equal(nube.fila("cuentas", 2)?.saldo, 64688, "se suma una sola vez (no 102.188)");
    assert.equal(await saldoLocalMP(), 64688);
  });

  test("dos cambios seguidos del dispositivo entre syncs se suben tal cual", async () => {
    await sincronizadoEn(1000);
    await bovedaDB.cuentas.update(2, { saldo: 900 });
    await bovedaDB.cuentas.update(2, { saldo: 850 });
    await pushToCloud();
    assert.equal(nube.fila("cuentas", 2)?.saldo, 850);
  });
});

describe("previsiones (calendario)", () => {
  const datos = {
    tipo: "ahorro" as const,
    titulo: "Aguinaldo para la moto",
    fecha: "2027-06-30",
    monto: 120000,
    moneda: "ARS" as const,
    repetir: "ninguna" as const,
  };

  test("se suben a la nube y otro dispositivo las baja con su borrado incluido", async () => {
    const viva = await crearPrevision(datos);
    const borrada = await crearPrevision({ ...datos, titulo: "Se cancela" });
    await borrarPrevision(borrada);

    const r = await pushToCloud();
    assert.ok(r.ok, r.detail);
    assert.equal(nube.fila("previsiones", viva)?.titulo, "Aguinaldo para la moto");
    assert.equal(nube.fila("previsiones", borrada)?.eliminado, true);

    // "Otro dispositivo": base vacía que sólo baja de la nube.
    await bovedaDB.delete();
    await bovedaDB.open();
    vaciarLocalStorage();
    const bajada = await pullFromCloud();
    assert.ok(bajada.ok, bajada.detail);
    assert.equal((await bovedaDB.previsiones.get(viva))?.monto, 120000);
    assert.equal((await bovedaDB.previsiones.get(borrada))?.eliminado, true, "el borrado no resucita");
  });
});

describe("sesión con la nube (la nube cerrada a usuarios anónimos)", () => {
  const RLS = 'new row violates row-level security policy for table "transacciones"';

  test("sin sesión, un rechazo de la nube pide iniciar sesión en vez de mandar a correr el SQL", async () => {
    nube.sesion = false;
    nube.rechazarSi(() => RLS);
    await bovedaDB.transacciones.add({ ...gasto(100) });

    const r = await pushToCloud();
    assert.equal(r.ok, false);
    assert.match(r.detail ?? "", /Iniciá sesión/);
    assert.doesNotMatch(r.detail ?? "", /schema\.sql/);
    assert.doesNotMatch(r.detail ?? "", /row-level security|·/, "un solo aviso, sin la lista técnica de tablas");
    assert.equal(await bovedaDB.transacciones.count(), 1, "lo local no se toca");
  });

  test("con sesión, el mismo rechazo sí apunta al SQL de políticas", async () => {
    nube.rechazarSi(() => RLS);
    await bovedaDB.transacciones.add({ ...gasto(100) });

    const r = await pushToCloud();
    assert.equal(r.ok, false);
    assert.match(r.detail ?? "", /supabase_sync_schema\.sql/);
    assert.doesNotMatch(r.detail ?? "", /Iniciá sesión/);
  });

  test("sin sesión, bajar de una nube que devuelve todo vacío avisa y no toca lo local", async () => {
    nube.sesion = false;
    await bovedaDB.transacciones.add({ ...gasto(100) });

    const r = await pullFromCloud();
    assert.ok(r.ok);
    assert.match(r.message, /iniciá sesión/i);
    assert.equal(await bovedaDB.transacciones.count(), 1);
    assert.equal((await bovedaDB.cuentas.count()), 3);
  });

  test("con sesión y la nube vacía el mensaje es el de siempre", async () => {
    const r = await pullFromCloud();
    assert.ok(r.ok);
    assert.doesNotMatch(r.message, /iniciá sesión/i);
  });

  test("sin sesión pero con datos en la nube (todavía abierta) se sincroniza normal", async () => {
    nube.sesion = false;
    nube.sembrar("transacciones", [{ id: 30, descripcion: "x", last_updated: "2026-10-13T10:00:00.000Z" }]);
    const r = await pullFromCloud();
    assert.ok(r.ok);
    assert.doesNotMatch(r.message, /iniciá sesión/i);
    assert.ok(await bovedaDB.transacciones.get(30));
  });
});

describe("claves naturales (el mismo dato cargado en dos dispositivos)", () => {
  const dia = (id: number, fecha: string, last_updated: string, turno = "completo") => ({
    id,
    fecha,
    turno,
    monto: turno === "completo" ? 40000 : 20000,
    last_updated,
  });

  test("el mismo día con otro id y la nube más nueva: gana la nube y no queda ningún error", async () => {
    await bovedaDB.dias_trabajados.add({ fecha: "2026-10-05", turno: "completo", monto: 40000 });
    nube.sembrar("dias_trabajados", [
      dia(111, "2026-10-05", FUTURO, "medio"),
      dia(222, "2026-10-06", FUTURO),
    ]);

    const r = await pullFromCloud();
    assert.ok(r.ok, r.detail);
    const dias = await bovedaDB.dias_trabajados.orderBy("fecha").toArray();
    assert.deepEqual(dias.map((d) => [d.id, d.fecha, d.turno]), [
      [111, "2026-10-05", "medio"],
      [222, "2026-10-06", "completo"],
    ]);
  });

  test("el mismo día y la fila local más nueva: adopta el id de la nube y la sube sin chocar", async () => {
    nube.unica("dias_trabajados", "fecha");
    nube.sembrar("dias_trabajados", [dia(111, "2026-10-05", VIEJO, "completo")]);
    await bovedaDB.dias_trabajados.add({ fecha: "2026-10-05", turno: "medio", monto: 20000 }); // sellada con la hora de hoy

    // Sin resolver, subir la fila local chocaría con la restricción única de la nube.
    const choque = await pushToCloud();
    assert.equal(choque.ok, false);
    assert.match(choque.detail ?? "", /duplicate key/);

    const bajada = await pullFromCloud();
    assert.ok(bajada.ok, bajada.detail);
    assert.equal(bajada.conflictos, 1);
    assert.deepEqual((await bovedaDB.dias_trabajados.toArray()).map((d) => [d.id, d.turno]), [[111, "medio"]]);

    const subida = await pushToCloud();
    assert.ok(subida.ok, subida.detail);
    assert.equal(nube.fila("dias_trabajados", 111)?.turno, "medio");
    assert.equal(nube.filas("dias_trabajados").length, 1);
  });

  test("lo que baja la nube con una clave repetida no dispara el auto-push (sólo lo reasignado se sube)", async () => {
    let avisos = 0;
    const quitar = onEscrituraLocal(() => void (avisos += 1));
    await bovedaDB.dias_trabajados.add({ fecha: "2026-10-05", turno: "completo", monto: 40000 });
    await esperar();
    avisos = 0;
    nube.sembrar("dias_trabajados", [dia(111, "2026-10-05", FUTURO, "medio")]);

    await pullFromCloud();
    await esperar();
    assert.equal(avisos, 0);
    quitar();
  });

  test("una marca de hábito duplicada en la nube (sin restricción única) converge a la más nueva y es estable", async () => {
    const marca = (id: number, hecho: boolean, last_updated: string) => ({
      id,
      habito_id: 4,
      fecha: "2026-10-05",
      hecho,
      last_updated,
    });
    nube.sembrar("habito_registros", [
      marca(5, false, "2026-10-13T10:00:00.000Z"),
      marca(9, true, "2026-10-13T12:00:00.000Z"),
    ]);

    const r1 = await pullFromCloud();
    assert.ok(r1.ok, r1.detail);
    assert.deepEqual((await bovedaDB.habito_registros.toArray()).map((m) => [m.id, m.hecho]), [[9, true]]);

    const r2 = await pullFromCloud();
    assert.ok(r2.ok, r2.detail);
    assert.equal(r2.conflictos, 0);
    assert.deepEqual((await bovedaDB.habito_registros.toArray()).map((m) => [m.id, m.hecho]), [[9, true]]);
  });

  test("una clave de configuración con otro id en la nube reemplaza a la local sin chocar", async () => {
    // La base nueva trae la cotización por defecto (id 1, sello de época).
    const local = await bovedaDB.configuracion.where("clave").equals("cotizacion_usd").first();
    assert.equal(local?.id, 1);
    nube.sembrar("configuracion", [
      { id: 77, clave: "cotizacion_usd", valor: "1450", last_updated: "2026-10-13T10:00:00.000Z" },
    ]);

    const r = await pullFromCloud();
    assert.ok(r.ok, r.detail);
    const filas = await bovedaDB.configuracion.where("clave").equals("cotizacion_usd").toArray();
    assert.deepEqual(filas.map((f) => [f.id, f.valor]), [[77, "1450"]]);
  });

  test("con descarga forzada la nube gana aunque la fila local sea más nueva", async () => {
    await bovedaDB.dias_trabajados.put({ id: 1, fecha: "2026-10-05", turno: "completo", monto: 40000, last_updated: FUTURO });
    nube.sembrar("dias_trabajados", [dia(111, "2026-10-05", VIEJO, "medio")]);

    await pullFromCloud({ forzar: true });
    assert.deepEqual((await bovedaDB.dias_trabajados.toArray()).map((d) => [d.id, d.turno]), [[111, "medio"]]);
  });
});

describe("resúmenes de tarjeta (montos que se suman entre dispositivos)", () => {
  const SELLO = "2026-10-13T10:00:00.000Z";
  const resumen = (monto_total: number, monto_pagado: number, last_updated: string) => ({
    id: 5,
    tarjeta_id: 1,
    periodo: "2026-12",
    monto_total,
    monto_pagado,
    estado: monto_pagado <= 0 ? "pendiente" : monto_pagado >= monto_total ? "pagada" : "parcial",
    last_updated,
  });
  const local = async () => bovedaDB.deudas_tarjetas.get(5);

  /** Deja el dispositivo y la nube de acuerdo en el resumen (y registra ese punto en común). */
  async function sincronizadoEn(total: number, pagado: number) {
    nube.sembrar("deudas_tarjetas", [resumen(total, pagado, SELLO)]);
    const r = await pullFromCloud();
    assert.ok(r.ok, r.detail);
    assert.equal((await local())?.monto_total, total);
  }

  test("los dos cargaron una compra en cuotas en el mismo período: se suman las dos", async () => {
    await sincronizadoEn(100000, 0);

    nube.sembrar("deudas_tarjetas", [resumen(150000, 0, FUTURO)]); // otro dispositivo: +50.000
    await bovedaDB.deudas_tarjetas.update(5, { monto_total: 130000, estado: "pendiente" }); // este, desactualizado: +30.000

    const r = await pushToCloud();
    assert.ok(r.ok, r.detail);
    assert.equal(r.conflictos, 1);
    assert.equal(nube.fila("deudas_tarjetas", 5)?.monto_total, 180000);
    assert.equal((await local())?.monto_total, 180000);
  });

  test("cada dispositivo movió un campo distinto: se conserva cada cambio y el estado se recalcula", async () => {
    await sincronizadoEn(100000, 0);

    nube.sembrar("deudas_tarjetas", [resumen(150000, 0, FUTURO)]); // la nube: +50.000 de consumos
    await bovedaDB.deudas_tarjetas.update(5, { monto_pagado: 40000, estado: "parcial" }); // acá: se pagaron 40.000

    const r = await pushToCloud();
    assert.ok(r.ok, r.detail);
    const enNube = nube.fila("deudas_tarjetas", 5);
    assert.deepEqual([enNube?.monto_total, enNube?.monto_pagado, enNube?.estado], [150000, 40000, "parcial"]);
  });

  test("si se pagó todo entre los dos cambios el estado queda pagada", async () => {
    await sincronizadoEn(100000, 0);
    nube.sembrar("deudas_tarjetas", [resumen(100000, 60000, FUTURO)]); // otro dispositivo pagó 60.000
    await bovedaDB.deudas_tarjetas.update(5, { monto_pagado: 40000, estado: "parcial" }); // acá se pagaron 40.000

    await pushToCloud();
    const enNube = nube.fila("deudas_tarjetas", 5);
    assert.deepEqual([enNube?.monto_pagado, enNube?.estado], [100000, "pagada"]);
  });

  test("el mismo conflicto resuelto en un pull también conserva los dos cambios", async () => {
    await sincronizadoEn(100000, 0);
    nube.sembrar("deudas_tarjetas", [resumen(150000, 0, FUTURO)]);
    await bovedaDB.deudas_tarjetas.update(5, { monto_total: 130000 });

    const r = await pullFromCloud();
    assert.equal(r.conflictos, 1);
    assert.equal((await local())?.monto_total, 180000);
    await pushToCloud();
    assert.equal(nube.fila("deudas_tarjetas", 5)?.monto_total, 180000);
  });

  test("si el push falla justo después de conciliar, al reintentar no se suma dos veces", async () => {
    await sincronizadoEn(100000, 0);
    nube.sembrar("deudas_tarjetas", [resumen(150000, 0, FUTURO)]);
    await bovedaDB.deudas_tarjetas.update(5, { monto_total: 130000 });

    let rechazar = true;
    nube.rechazarSi((t) => (t === "deudas_tarjetas" && rechazar ? "falló la red" : null));
    assert.equal((await pushToCloud()).ok, false);
    assert.equal(nube.fila("deudas_tarjetas", 5)?.monto_total, 150000, "la nube sigue igual");

    rechazar = false;
    await pushToCloud();
    assert.equal(nube.fila("deudas_tarjetas", 5)?.monto_total, 180000, "se suma una sola vez");
  });

  test("sólo cambió un lado: se transmite tal cual, sin sumas raras", async () => {
    await sincronizadoEn(100000, 0);
    await bovedaDB.deudas_tarjetas.update(5, { monto_total: 130000 });
    await pushToCloud();
    assert.equal(nube.fila("deudas_tarjetas", 5)?.monto_total, 130000);

    nube.sembrar("deudas_tarjetas", [resumen(130000, 25000, FUTURO)]);
    await pullFromCloud();
    assert.equal((await local())?.monto_pagado, 25000);
  });
});

describe("datos por usuario en la nube", () => {
  test("los upsert usan la clave (user_id, id): cada usuario tiene sus propios ids", async () => {
    await agregar(gasto(100));
    await pushToCloud();
    assert.ok(nube.conflictos.length > 0);
    assert.ok(nube.conflictos.every((c) => c === "user_id,id"), nube.conflictos.join(" | "));
  });

  test("el dueño (user_id) de la nube no se copia a la base local", async () => {
    nube.sembrar("cuentas", [
      { id: 2, user_id: "u-1", nombre: "Mercado Pago", tipo: "digital", moneda: "ARS", saldo: 500, last_updated: FUTURO },
    ]);
    await pullFromCloud();
    const fila = (await bovedaDB.cuentas.get(2)) as unknown as Record<string, unknown>;
    assert.equal(fila.saldo, 500);
    assert.equal("user_id" in fila, false);
  });

  test("lo que se sube no lleva user_id: lo completa la nube con la sesión", async () => {
    await agregar(gasto(100));
    await pushToCloud();
    for (const f of nube.filas("transacciones")) assert.equal("user_id" in f, false);
  });
});
