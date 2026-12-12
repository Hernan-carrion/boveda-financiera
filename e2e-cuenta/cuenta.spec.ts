import { expect, test, type Page } from "@playwright/test";

const UID = "11111111-1111-4111-8111-111111111111";
const EMAIL = "prueba@ejemplo.test";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const vence = Math.floor(Date.now() / 1000) + 3600;
const TOKEN = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: UID, exp: vence, role: "authenticated" })}.ZmlybWE`;
const USUARIO = { id: UID, email: EMAIL, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const SESION = { access_token: TOKEN, refresh_token: "r", expires_in: 3600, expires_at: vence, token_type: "bearer", user: USUARIO };
const ENLACE = `#access_token=${TOKEN}&refresh_token=r&expires_in=3600&token_type=bearer&type=recovery`;

/** Supabase de mentira. Devuelve lo que se le pidió, para poder comprobarlo. */
async function nubeDeMentira(page: Page) {
  const pedidos = { recuperar: [] as { url: string; email: string }[], nuevaClave: [] as string[] };
  await page.route("https://nube.invalid/**", async (route) => {
    const pedido = route.request();
    const url = new URL(pedido.url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }, body: JSON.stringify(body) });
    if (pedido.method() === "OPTIONS") return json({});
    if (url.pathname === "/auth/v1/recover") {
      pedidos.recuperar.push({ url: pedido.url(), email: pedido.postDataJSON().email });
      return json({});
    }
    if (url.pathname === "/auth/v1/user") {
      if (pedido.method() === "PUT") pedidos.nuevaClave.push(pedido.postDataJSON().password);
      return json(USUARIO);
    }
    if (url.pathname.startsWith("/auth/v1/token")) return json(SESION);
    return json([]);
  });
  return pedidos;
}

test("sin sesión no se ve la app", async ({ page }) => {
  await nubeDeMentira(page);
  await page.goto("/movimientos/");
  await expect(page.getByText("Entrá con tu cuenta o creá una")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Principal" })).toHaveCount(0);
});

test("pedir la recuperación manda el correo con la vuelta a /acceso", async ({ page }) => {
  const pedidos = await nubeDeMentira(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Olvidé mi contraseña" }).click();
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByText(/Si ese email tiene una cuenta/)).toBeVisible();
  expect(pedidos.recuperar).toHaveLength(1);
  expect(pedidos.recuperar[0].email).toBe(EMAIL);
  expect(decodeURIComponent(pedidos.recuperar[0].url)).toContain("redirect_to=http://localhost:3101/acceso/");
});

for (const [nombre, destino] of [
  ["a /acceso", "/acceso/"],
  ["a la portada (sin Redirect URL configurada)", "/"],
]) {
  test(`abrir el enlace del correo ${nombre} permite elegir la contraseña nueva y entrar`, async ({ page }) => {
    const pedidos = await nubeDeMentira(page);
    await page.goto(destino + ENLACE);

    await expect(page.getByText("Elegí tu contraseña nueva.")).toBeVisible();
    expect(page.url()).not.toContain("access_token");

    await page.getByLabel(/Contraseña nueva/).fill("corta");
    await page.getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(page.getByText(/al menos 8 caracteres/).last()).toBeVisible();

    await page.getByLabel(/Contraseña nueva/).fill("clave-nueva-123");
    await page.getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(page).toHaveURL(/localhost:3101\/$/);
    await expect(page.getByRole("navigation", { name: "Principal" }).first()).toBeVisible();
    expect(pedidos.nuevaClave).toEqual(["clave-nueva-123"]);
    // Quedó usando la base local de esa cuenta.
    expect(await page.evaluate(() => localStorage.getItem("huella_usuario_activo"))).toBe(UID);
  });
}

test("si la sesión se cae con la app abierta, se vuelve a pedir la cuenta", async ({ page }) => {
  await nubeDeMentira(page);
  await page.goto("/");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Contraseña").fill("clave-nueva-123");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page.getByRole("navigation", { name: "Principal" }).first()).toBeVisible();

  // El servidor revoca la sesión: el siguiente intento de renovarla falla.
  await page.route("https://nube.invalid/auth/v1/token**", (r) =>
    r.fulfill({ status: 400, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ error: "invalid_grant", error_code: "refresh_token_not_found" }) }),
  );
  await page.evaluate(() => {
    const clave = Object.keys(localStorage).find((k) => k.endsWith("-auth-token"))!;
    const sesion = JSON.parse(localStorage.getItem(clave)!);
    localStorage.setItem(clave, JSON.stringify({ ...sesion, expires_at: 1 }));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByText("Entrá con tu cuenta o creá una")).toBeVisible({ timeout: 20_000 });
});
