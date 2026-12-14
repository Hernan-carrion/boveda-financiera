import { expect, test } from "@playwright/test";

test.describe("flujos críticos", () => {
  test("registrar un gasto escrito en lenguaje natural", async ({ page }) => {
    await page.goto("/");
    await page.getByPlaceholder(/5000 nafta ypf con mp/).fill("5000 nafta ypf con mp");
    await page.getByRole("button", { name: "Analizar" }).click();

    // El motor entiende monto, cuenta y categoría antes de guardar.
    await expect(page.getByText("Mercado Pago").first()).toBeVisible();
    await expect(page.getByText("Vehículo").first()).toBeVisible();
    await page.getByRole("button", { name: /Confirmar y guardar/ }).click();

    await page.goto("/movimientos");
    await expect(page.getByText("5000 nafta ypf con mp")).toBeVisible();
  });

  test("cobrar el sueldo lo acredita y queda en los movimientos", async ({ page }) => {
    await page.goto("/");
    await page.getByPlaceholder("Monto").fill("300000");
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    await expect(page.getByText(/Sueldo acreditado a Mercado Pago/)).toBeVisible();

    await page.goto("/movimientos");
    await expect(page.getByText("Cobro de sueldo")).toBeVisible();
  });

  test("anotar una previsión en el calendario la lista en el mes", async ({ page }) => {
    await page.goto("/calendario");
    await expect(page.getByRole("heading", { name: "Calendario" }).first()).toBeVisible();

    await page.getByLabel("Qué esperás").fill("Alquiler");
    await page.getByLabel("Monto previsto").fill("80000");
    // Acotado al formulario: el calendario tiene otros botones "Agregar" (sugeridas, etc.).
    await page
      .locator("section", { hasText: "Agregar una previsión" })
      .getByRole("button", { name: "Agregar", exact: true })
      .click();

    const lista = page.locator("section", { hasText: /^Todo / });
    await expect(lista.getByText("Alquiler")).toBeVisible();
  });

  test("el PIN bloquea la app y sólo el correcto la abre", async ({ page }) => {
    await page.goto("/configuracion");
    await page.getByLabel("PIN nuevo").fill("4821");
    await page.getByRole("button", { name: "Activar PIN" }).click();
    await expect(page.getByText(/PIN guardado/)).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Huella bloqueada" })).toBeVisible();

    await page.locator("#pin").fill("1111");
    await page.getByRole("button", { name: "Desbloquear" }).click();
    await expect(page.getByText("PIN incorrecto.")).toBeVisible();

    await page.locator("#pin").fill("4821");
    await page.getByRole("button", { name: "Desbloquear" }).click();
    await expect(page.getByRole("heading", { name: "Huella bloqueada" })).toBeHidden();
    await expect(page.getByText("Copias automáticas")).toBeVisible();
  });

  test("sueldo diario: lo cobrado de más hoy se descuenta mañana", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-10T15:00:00") });
    await page.goto("/configuracion");
    await page.getByRole("switch", { name: /Llevar la cuenta del sueldo entre días/ }).click();
    await expect(page.getByText(/se cuenta desde hoy/)).toBeVisible();

    // Hoy corresponden 40.000 (dos turnos de 20.000) y se retiran 60.000.
    await page.goto("/");
    await page.getByPlaceholder("Monto").fill("60000");
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    await expect(page.getByText(/Sueldo acreditado a Mercado Pago/)).toBeVisible();

    // Mañana: queda el saldo en contra y corresponden 20.000.
    await page.clock.setFixedTime(new Date("2026-12-11T15:00:00"));
    await page.reload();
    await expect(page.getByText(/Cobraste .* de más en días anteriores/)).toBeVisible();
    await expect(page.getByPlaceholder("Monto")).toHaveValue("20000");
    await expect(page.getByRole("button", { name: /Cobrar turno 2 de 2/ })).toBeVisible();
  });

  test("el saldo del sueldo (a favor / en contra) es el mismo en dashboard, calendario y cuenta sueldo", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-10T15:00:00") });
    await page.goto("/configuracion");
    await page.getByRole("switch", { name: /Llevar la cuenta del sueldo entre días/ }).click();
    await expect(page.getByText(/se cuenta desde hoy/)).toBeVisible();

    // Hoy trabajé sólo un turno (medio) en la Cuenta sueldo: corresponden 20.000.
    await page.goto("/sueldo");
    await page.getByRole("button", { name: "10", exact: true }).click();
    await page.goto("/");
    await expect(page.getByPlaceholder("Monto")).toHaveValue("20000");
    await expect(page.getByText(/Saldo del sueldo:.*A tu favor/)).toBeVisible(); // todavía no cobré: me deben

    // Cobro 40.000 (de más): queda 20.000 en contra, y se ve igual en las tres pantallas.
    await page.getByPlaceholder("Monto").fill("40000");
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    await expect(page.getByText(/Sueldo acreditado a Mercado Pago/)).toBeVisible();
    for (const ruta of ["/", "/calendario", "/sueldo"]) {
      await page.goto(ruta);
      await expect(page.getByText(/Saldo del sueldo:.*En tu contra.*20.000/)).toBeVisible();
    }
  });

  test("fijar el saldo inicial (8.550 a favor, hoy cobrado) lo muestra el dashboard y cobra por turno", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-10T15:00:00") });
    await page.goto("/configuracion");
    await page.getByLabel("Saldo del sueldo", { exact: true }).fill("8550");
    await page.getByRole("button", { name: "Fijar saldo" }).click();
    await expect(page.getByText(/Saldo fijado: a tu favor/)).toBeVisible();

    await page.goto("/");
    await expect(page.getByText(/Saldo del sueldo:.*A tu favor.*8.550/)).toBeVisible();
    // Hoy ya está cobrado salvo los 8.550 que te deben: un turno saldado y el otro por cobrar.
    await expect(page.getByText(/2 turnos de .*20.000.* cobrados 1 de 2/)).toBeVisible();

    await page.getByRole("button", { name: /Cobrar turno 2 de 2/ }).click();
    await expect(page.getByText(/Sueldo acreditado a Mercado Pago/)).toBeVisible();
    await expect(page.getByText(/cobrados 2 de 2/)).toBeVisible();
  });

  test("ajustar el saldo de Mercado Pago desde el calendario cambia dashboard y proyección", async ({ page }) => {
    await page.goto("/calendario");
    const fila = page.locator("div", { hasText: /^Mercado Pago/ }).filter({ has: page.getByRole("button", { name: "Ajustar saldo" }) }).last();
    await fila.getByRole("button", { name: "Ajustar saldo" }).click();
    await page.getByLabel("Saldo real de Mercado Pago").fill("101800");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/101.800/).first()).toBeVisible();
    await expect(page.getByText(/Hoy tenés .*101.800/)).toBeVisible();

    await page.goto("/");
    await expect(page.getByText(/101.800/).first()).toBeVisible();
  });

  test("fijar el estimado de hoy en 110.000 deja ese número en el calendario", async ({ page }) => {
    await page.goto("/calendario");
    await page.getByLabel("Saldo estimado de hoy").fill("110000");
    await page.getByRole("button", { name: "Fijar estimado de hoy" }).click();
    await expect(page.getByText(/Estimado de hoy: .*110.000/)).toBeVisible();
    await expect(page.getByText(/Hoy tenés .*110.000/)).toBeVisible();
  });

  test("saldos iniciales: Mercado Pago 101.800 + sueldo 8.550 a favor da un estimado de hoy de 110.350", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-10T15:00:00") });
    // Base del sueldo: 8.550 a favor contando hoy.
    await page.goto("/configuracion");
    await page.getByLabel("Saldo del sueldo", { exact: true }).fill("8550");
    await page.getByRole("button", { name: "Fijar saldo" }).click();
    await expect(page.getByText(/Saldo fijado: a tu favor/)).toBeVisible();

    // Base de la cuenta: Mercado Pago 101.800.
    await page.goto("/calendario");
    const fila = page.locator("div", { hasText: /^Mercado Pago/ }).filter({ has: page.getByRole("button", { name: "Ajustar saldo" }) }).last();
    await fila.getByRole("button", { name: "Ajustar saldo" }).click();
    await page.getByLabel("Saldo real de Mercado Pago").fill("101800");
    await page.getByRole("button", { name: "Guardar" }).click();

    await expect(page.getByText(/Estimado de hoy: .*110.350/)).toBeVisible();
  });

  test("tarjetas: un solo pago con el total neto de las suscripciones y detalle por tarjeta", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-10T15:00:00") });

    // Una suscripción que se descuenta de la tarjeta.
    await page.goto("/suscripciones");
    await page.getByLabel("Descripción", { exact: true }).fill("Netflix");
    await page.getByLabel("Monto", { exact: true }).fill("6000");
    await page.getByLabel(/Se descuenta de la tarjeta/).check();
    await page.getByRole("button", { name: "Crear" }).click();

    // Dos tarjetas con su resumen de diciembre.
    await page.goto("/tarjetas");
    for (const [nombre, monto] of [["Naranja", "50000"], ["Master", "30000"]] as const) {
      await page.getByPlaceholder("Visa Galicia").fill(nombre);
      await page.locator("form", { has: page.getByPlaceholder("Visa Galicia") }).getByRole("button", { name: "Agregar" }).click();
      await expect(page.getByText("Tarjeta agregada ✓")).toBeVisible();
      const compra = page.locator("form", { has: page.getByPlaceholder("Heladera, viaje, insumos…") });
      await compra.locator("select").first().selectOption({ label: nombre });
      await compra.getByPlaceholder("Heladera, viaje, insumos…").fill("Compra " + nombre);
      await compra.getByLabel("Monto total").fill(monto);
      await compra.getByLabel("Cantidad de cuotas").fill("1");
      await compra.getByLabel("Período de la 1ª cuota").fill("2026-12");
      await compra.getByRole("button", { name: "Registrar" }).click();
    }

    const bloque = page.locator("section", { hasText: "Pago único de tarjetas" });
    await expect(bloque.getByText("Naranja: $ 50.000")).toBeVisible();
    await expect(bloque.getByText("Master: $ 30.000")).toBeVisible();
    await expect(bloque.getByText(/Total tarjetas .{1,3}80.000.{0,4} . suscripciones .{1,3}6.000/)).toBeVisible();

    await bloque.getByLabel("Pagar 2026-12 desde").selectOption({ label: "Mercado Pago" });
    await bloque.getByRole("button", { name: /Pagar .{1,3}74.000/ }).click();
    await expect(page.getByText(/Pago único registrado/)).toBeVisible();

    await page.goto("/movimientos");
    await expect(page.getByText(/Pago tarjetas 2026-12/)).toHaveCount(1);
  });

  test("cada usuario del dispositivo ve sólo sus datos", async ({ page }) => {
    const OTRO = "22222222-2222-4222-8222-222222222222";
    await page.goto("/");
    await page.getByPlaceholder(/5000 nafta ypf con mp/).fill("1234 dato del primero");
    await page.getByRole("button", { name: "Analizar" }).click();
    await page.getByRole("button", { name: /Confirmar y guardar/ }).click();
    await page.goto("/movimientos");
    await expect(page.getByText("1234 dato del primero")).toBeVisible();

    // Otro usuario en el mismo navegador: base propia, sin los datos del primero.
    await page.evaluate((uid) => localStorage.setItem("huella_usuario_activo", uid), OTRO);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Movimientos" }).first()).toBeVisible();
    await expect(page.getByText("1234 dato del primero")).toHaveCount(0);

    // Al volver el primero, sus datos siguen ahí.
    await page.evaluate(() => localStorage.removeItem("huella_usuario_activo"));
    await page.reload();
    await expect(page.getByText("1234 dato del primero")).toBeVisible();
  });

  test("pantalla de acceso: crear cuenta, recuperar contraseña y enlaces vencidos", async ({ page }) => {
    await page.goto("/acceso/");
    await expect(page.getByText("Iniciá sesión.")).toBeVisible();

    await page.getByRole("button", { name: "Crear una cuenta" }).click();
    await expect(page.getByText("Creá tu cuenta.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Crear cuenta" })).toBeVisible();

    await page.getByRole("button", { name: "Ya tengo cuenta" }).click();
    await page.getByRole("button", { name: "Olvidé mi contraseña" }).click();
    await expect(page.getByRole("button", { name: "Enviar enlace" })).toBeVisible();

    // Un enlace de correo vencido da un mensaje claro y no deja tokens en la URL.
    await page.goto("/");
    await page.goto("/acceso/#error=access_denied&error_description=Email+link+is+invalid+or+has+expired");
    await expect(page.getByText(/El enlace venció/)).toBeVisible();
    expect(page.url()).not.toContain("error");
  });

  test("para crear la cuenta hay que aceptar los términos, y las páginas legales se leen", async ({ page }) => {
    await page.goto("/acceso/");
    await page.getByRole("button", { name: "Crear una cuenta" }).click();
    await expect(page.getByRole("button", { name: "Crear cuenta" })).toBeDisabled();
    await page.getByRole("checkbox").check();
    await expect(page.getByRole("button", { name: "Crear cuenta" })).toBeEnabled();

    await page.getByRole("main").getByRole("link", { name: "política de privacidad" }).click();
    await expect(page.getByRole("heading", { name: "Política de privacidad" })).toBeVisible();
    await page.goto("/legal/terminos/");
    await expect(page.getByText("No es asesoramiento financiero")).toBeVisible();
  });

  test("cobrar el sueldo en efectivo lo acredita en la cuenta de efectivo", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "Efectivo" }).click();
    await page.getByPlaceholder("Monto").fill("25000");
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    await expect(page.getByText(/Sueldo acreditado a Efectivo/)).toBeVisible();

    await page.goto("/movimientos");
    await expect(page.getByText("Cobro de sueldo")).toBeVisible();
    // Filtrando por la cuenta de efectivo el cobro sigue ahí; por Mercado Pago no.
    await page.getByLabel("Cuenta").selectOption({ label: "Efectivo Pesos" });
    await expect(page.getByText("Cobro de sueldo")).toBeVisible();
    await page.getByLabel("Cuenta").selectOption({ label: "Mercado Pago" });
    await expect(page.getByText("Cobro de sueldo")).toHaveCount(0);
  });

  test("en domingo apagado el saldo a favor se ve pero no se puede cobrar", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-12T15:00:00") }); // sábado
    await page.goto("/configuracion");
    await page.getByRole("switch", { name: /Llevar la cuenta del sueldo entre días/ }).click();
    await expect(page.getByText(/se cuenta desde hoy/)).toBeVisible();
    await page.goto("/calendario");
    await page.getByRole("switch", { name: /Cobro los domingos/ }).click();

    await page.clock.setFixedTime(new Date("2026-12-13T15:00:00")); // domingo, sin haber cobrado
    await page.goto("/");
    await expect(page.getByText(/Hoy no es día de cobro: tenés .* a favor/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Cobrar", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: /Cobrar turno/ })).toHaveCount(0);
  });
});
