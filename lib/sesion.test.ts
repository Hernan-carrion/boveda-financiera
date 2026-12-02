import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { iniciarSesion, obtenerSesion, traducirErrorAuth } from "./sesion.ts";

describe("traducirErrorAuth", () => {
  test("traduce los errores comunes y deja pasar el resto tal cual", () => {
    assert.equal(traducirErrorAuth("Invalid login credentials"), "Email o contraseña incorrectos.");
    assert.match(traducirErrorAuth("Email not confirmed"), /confirmado/);
    assert.match(traducirErrorAuth("email rate limit exceeded"), /Demasiados intentos/);
    assert.match(traducirErrorAuth("Failed to fetch"), /conectar/);
    assert.equal(traducirErrorAuth("algo raro"), "algo raro");
  });
});

describe("sin Supabase configurado", () => {
  test("no hay sesión y iniciar sesión avisa en vez de fallar en silencio", async () => {
    assert.equal(await obtenerSesion(), null);
    await assert.rejects(iniciarSesion("a@b.com", "x"), /no está configurado/);
  });
});
