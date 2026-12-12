import { defineConfig, devices } from "@playwright/test";

const PUERTO = 3101;

/**
 * E2E de las cuentas: la nube va "activada" contra un dominio que no existe y
 * cada test responde las llamadas de Supabase con `page.route`, así que nunca
 * se toca un proyecto real. Corre después del resto (Next no admite dos
 * servidores de desarrollo a la vez en la misma carpeta).
 */
export default defineConfig({
  testDir: "./e2e-cuenta",
  outputDir: "test-results/cuenta",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: { baseURL: `http://localhost:${PUERTO}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev -p ${PUERTO}`,
    url: `http://localhost:${PUERTO}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "https://nube.invalid",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "clave-de-prueba",
    },
  },
});
