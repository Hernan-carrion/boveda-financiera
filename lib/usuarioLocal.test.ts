import "./test-support/entorno";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import Dexie from "dexie";
import { vaciarLocalStorage } from "./test-support/entorno";
import {
  clavePorUsuario,
  duenoDeDatosPrevios,
  fijarUsuarioActivo,
  nombreBaseDe,
  requiereCambioDeBase,
  usuarioActivo,
} from "./usuarioLocal";
import { moverDatosDe, resumirDatos } from "./datosPrevios";
import { bovedaDB } from "./db";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("usuario activo del dispositivo", () => {
  beforeEach(() => vaciarLocalStorage());

  it("sin usuario usa la base de siempre y las claves sin sufijo", () => {
    assert.equal(usuarioActivo(), null);
    assert.equal(nombreBaseDe(null), "BovedaFinancieraDB");
    assert.equal(clavePorUsuario("x"), "x");
  });

  it("cada usuario tiene su propia base y sus propias claves", () => {
    assert.notEqual(nombreBaseDe(A), nombreBaseDe(B));
    fijarUsuarioActivo(A);
    assert.equal(usuarioActivo(), A);
    assert.equal(clavePorUsuario("x"), `x:${A}`);
    fijarUsuarioActivo(null);
    assert.equal(usuarioActivo(), null);
  });

  it("ignora ids que no son uuid (no arma nombres de base raros)", () => {
    fijarUsuarioActivo("../otro");
    assert.equal(usuarioActivo(), null);
    assert.equal(nombreBaseDe("../otro"), "BovedaFinancieraDB");
  });

  it("pide cambiar de base sólo si la sesión es de otro usuario", () => {
    assert.equal(requiereCambioDeBase(null), false);
    assert.equal(requiereCambioDeBase(A), true);
    fijarUsuarioActivo(A);
    assert.equal(requiereCambioDeBase(A.toUpperCase()), false);
    assert.equal(requiereCambioDeBase(B), true);
  });

  it("los datos previos se le ofrecen sólo al primer usuario del dispositivo", () => {
    assert.equal(duenoDeDatosPrevios(A), A);
    assert.equal(duenoDeDatosPrevios(B), A);
  });
});

describe("mover datos previos a la cuenta", () => {
  const ORIGEN = "BasePrevia_test";

  beforeEach(async () => {
    vaciarLocalStorage();
    await Dexie.delete(ORIGEN);
    await bovedaDB.delete();
    await bovedaDB.open();
    const origen = new Dexie(ORIGEN);
    origen.version(1).stores({ cuentas: "id", transacciones: "id", inexistente: "id" });
    await origen.open();
    await origen.table("cuentas").bulkPut([{ id: 1, nombre: "Efectivo", saldo: 500 }]);
    await origen.table("transacciones").bulkPut([
      { id: 10, monto: 1 },
      { id: 11, monto: 2 },
      { id: 12, monto: 3 },
      { id: 13, monto: 4 },
    ]);
    await origen.table("inexistente").bulkPut([{ id: 1 }]);
    origen.close();
  });

  it("una base recién sembrada no cuenta como datos", async () => {
    assert.equal(await resumirDatos("NoExiste_test"), null);
    const vacia = new Dexie("Vacia_test");
    vacia.version(1).stores({ cuentas: "id", configuracion: "id" });
    await vacia.open();
    await vacia.table("cuentas").bulkPut([{ id: 1, saldo: 0 }]);
    vacia.close();
    assert.equal(await resumirDatos("Vacia_test"), null);
    await Dexie.delete("Vacia_test");
  });

  it("resume lo que hay", async () => {
    const r = await resumirDatos(ORIGEN);
    assert.ok(r);
    assert.equal(r.filas, 6);
    assert.ok(r.tablas.includes("transacciones"));
  });

  it("copia las tablas que existen en la app y borra la base de origen", async () => {
    const copiadas = await moverDatosDe(ORIGEN);
    assert.equal(copiadas, 5);
    assert.equal(await bovedaDB.transacciones.count(), 4);
    assert.equal((await bovedaDB.cuentas.get(1))?.saldo, 500);
    assert.equal(await Dexie.exists(ORIGEN), false);
  });

  it("no se mueve a sí misma", async () => {
    await assert.rejects(() => moverDatosDe(bovedaDB.name), /misma base/);
  });
});

describe("mover datos previos: no pisa lo más nuevo de la cuenta", () => {
  const ORIGEN = "BasePrevia_test2";

  it("conserva la fila de la cuenta si es más nueva y trae la del dispositivo si es más vieja", async () => {
    vaciarLocalStorage();
    await Dexie.delete(ORIGEN);
    await bovedaDB.delete();
    await bovedaDB.open();
    await bovedaDB.cuentas.put({
      id: 2, nombre: "Mercado Pago", tipo: "digital", moneda: "ARS", saldo: 900, last_updated: "2026-12-01T00:00:00.000Z",
    });
    const origen = new Dexie(ORIGEN);
    origen.version(1).stores({ cuentas: "id" });
    await origen.open();
    await origen.table("cuentas").bulkPut([
      { id: 2, nombre: "Mercado Pago", tipo: "digital", moneda: "ARS", saldo: 100, last_updated: "2026-01-01T00:00:00.000Z" },
      { id: 1, nombre: "Efectivo Pesos", tipo: "efectivo", moneda: "ARS", saldo: 777 },
    ]);
    origen.close();
    await moverDatosDe(ORIGEN);
    assert.equal((await bovedaDB.cuentas.get(2))?.saldo, 900);
    assert.equal((await bovedaDB.cuentas.get(1))?.saldo, 777);
  });
});

import { debePedirCuenta } from "./usuarioLocal";

describe("cuenta obligatoria", () => {
  const base = { nubeConfigurada: true, tieneSesion: false, hayUsuarioPrevio: false, enLinea: true, enPantallaDeAcceso: false };

  it("sin sesión y con nube se pide la cuenta", () => {
    assert.equal(debePedirCuenta(base), true);
  });
  it("con sesión, sin nube o en la pantalla de acceso no se pide", () => {
    assert.equal(debePedirCuenta({ ...base, tieneSesion: true }), false);
    assert.equal(debePedirCuenta({ ...base, nubeConfigurada: false }), false);
    assert.equal(debePedirCuenta({ ...base, enPantallaDeAcceso: true }), false);
  });
  it("sin internet en un dispositivo que ya tuvo usuario no se deja afuera a nadie", () => {
    assert.equal(debePedirCuenta({ ...base, enLinea: false, hayUsuarioPrevio: true }), false);
    assert.equal(debePedirCuenta({ ...base, enLinea: false, hayUsuarioPrevio: false }), true);
  });
});
