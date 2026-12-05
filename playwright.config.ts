import { defineConfig, devices } from "@playwright/test";

const PUERTO = 3100;

/**
 * Tests de punta a punta: levantan la app en modo desarrollo y la manejan como
 * un usuario. La nube va SIEMPRE desactivada (variables en blanco, con un
 * espacio: un valor vacío se pisaría con el de .env.local) para que ningún test
 * pueda leer ni escribir en Supabase. Cada test arranca con un navegador limpio,
 * o sea una base IndexedDB nueva.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PUERTO}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev -p ${PUERTO}`,
    url: `http://localhost:${PUERTO}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: " ",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: " ",
    },
  },
});
