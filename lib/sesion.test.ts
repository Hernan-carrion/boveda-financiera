import "./test-support/entorno";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { iniciarSesion, leerEnlaceDeAcceso, obtenerSesion, traducirErrorAuth } from "./sesion";

describe("enlaces de los correos de Supabase", () => {
  it("reconoce el enlace de recuperación con sus tokens", () => {
    const e = leerEnlaceDeAcceso("#access_token=aaa&refresh_token=bbb&type=recovery&expires_in=3600");
    assert.equal(e.tipo, "recuperacion");
    assert.equal(e.accessToken, "aaa");
    assert.equal(e.refreshToken, "bbb");
  });

  it("reconoce la confirmación de la cuenta", () => {
    assert.equal(leerEnlaceDeAcceso("#access_token=a&refresh_token=b&type=signup").tipo, "confirmacion");
  });

  it("un enlace vencido da un mensaje claro", () => {
    const e = leerEnlaceDeAcceso("#error=access_denied&error_description=Email+link+is+invalid+or+has+expired");
    assert.equal(e.tipo, "error");
    assert.match(e.mensaje ?? "", /venció/);
  });

  it("sin datos o con tokens incompletos no es un enlace", () => {
    assert.equal(leerEnlaceDeAcceso("").tipo, "ninguno");
    assert.equal(leerEnlaceDeAcceso("#access_token=a").tipo, "ninguno");
  });
});

describe("mensajes de error de la cuenta", () => {
  it("traduce los más comunes", () => {
    assert.match(traducirErrorAuth("User already registered"), /ya tiene una cuenta/);
    assert.match(traducirErrorAuth("Password should be at least 6 characters"), /débil/);
    assert.match(traducirErrorAuth("Signups not allowed for this instance"), /no está habilitado/);
    assert.match(traducirErrorAuth("New password should be different from the old password."), /distinta/);
  });
});

describe("mensajes de error de la cuenta (originales)", () => {
  it("traduce los errores comunes y deja pasar el resto tal cual", () => {
    assert.equal(traducirErrorAuth("Invalid login credentials"), "Email o contraseña incorrectos.");
    assert.match(traducirErrorAuth("Email not confirmed"), /confirmado/);
    assert.match(traducirErrorAuth("email rate limit exceeded"), /Demasiados intentos/);
    assert.match(traducirErrorAuth("Failed to fetch"), /conectar/);
    assert.equal(traducirErrorAuth("algo raro"), "algo raro");
  });
});

describe("sin Supabase configurado", () => {
  it("no hay sesión y iniciar sesión avisa en vez de fallar en silencio", async () => {
    assert.equal(await obtenerSesion(), null);
    await assert.rejects(iniciarSesion("a@b.com", "x"), /no está configurado/);
  });
});
