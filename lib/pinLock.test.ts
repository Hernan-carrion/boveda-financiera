import "./test-support/entorno";
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  debeBloquear,
  esperaPorFallos,
  esperaRestante,
  limpiarFallos,
  registrarFallo,
  establecerPin,
  hayPin,
  pinValido,
  quitarPin,
  verificarPin,
} from "./pinLock";
import { vaciarLocalStorage } from "./test-support/entorno";

beforeEach(() => vaciarLocalStorage());

describe("PIN", () => {
  test("valida 4 a 8 números", () => {
    for (const ok of ["1234", "12345678", "0000"]) assert.equal(pinValido(ok), true, ok);
    for (const mal of ["123", "123456789", "12a4", "", "12 34", "١٢٣٤"]) assert.equal(pinValido(mal), false, mal);
  });

  test("sin PIN configurado no hay bloqueo y nada verifica", async () => {
    assert.equal(hayPin(), false);
    assert.equal(await verificarPin("1234"), false);
  });

  test("establece, verifica el correcto y rechaza el incorrecto", async () => {
    await establecerPin("4821");
    assert.equal(hayPin(), true);
    assert.equal(await verificarPin("4821"), true);
    assert.equal(await verificarPin("4822"), false);
    assert.equal(await verificarPin("abcd"), false);
  });

  test("no guarda el PIN en claro y usa sal distinta cada vez", async () => {
    await establecerPin("4821");
    const a = window.localStorage.getItem("huella_pin") ?? "";
    assert.ok(!a.includes("4821"));
    await establecerPin("4821");
    const b = window.localStorage.getItem("huella_pin") ?? "";
    assert.notEqual(a, b);
    assert.equal(await verificarPin("4821"), true);
  });

  test("un PIN inválido no se guarda", async () => {
    await assert.rejects(establecerPin("12"), /entre 4 y 8/);
    assert.equal(hayPin(), false);
  });

  test("quitar el PIN lo borra; un valor dañado cuenta como sin PIN", async () => {
    await establecerPin("4821");
    quitarPin();
    assert.equal(hayPin(), false);
    window.localStorage.setItem("huella_pin", "{no es json");
    assert.equal(hayPin(), false);
  });
});

describe("espera por intentos fallidos", () => {
  test("los primeros 5 son libres, después 30 s que se duplican con tope de 15 min", () => {
    assert.equal(esperaPorFallos(0), 0);
    assert.equal(esperaPorFallos(4), 0);
    assert.equal(esperaPorFallos(5), 30);
    assert.equal(esperaPorFallos(6), 60);
    assert.equal(esperaPorFallos(7), 120);
    assert.equal(esperaPorFallos(40), 900);
  });
});

describe("autobloqueo", () => {
  test("bloquea tras el minuto en segundo plano, no antes, y nunca si no se ocultó", () => {
    assert.equal(debeBloquear(null, 1_000_000), false);
    assert.equal(debeBloquear(0, 59_999), false);
    assert.equal(debeBloquear(0, 60_000), true);
    assert.equal(debeBloquear(0, 10_000, 0), true);
  });
});

describe("espera persistente", () => {
  test("tras 5 fallos hay que esperar 30 s, que van bajando, y acertar limpia todo", () => {
    for (let i = 0; i < 4; i++) registrarFallo(1_000);
    assert.equal(esperaRestante(1_000), 0);
    registrarFallo(1_000);
    assert.equal(esperaRestante(1_000), 30);
    assert.equal(esperaRestante(11_000), 20);
    assert.equal(esperaRestante(40_000), 0);
    limpiarFallos();
    assert.equal(esperaRestante(1_000), 0);
  });
});
