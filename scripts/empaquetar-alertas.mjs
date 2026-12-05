// Función de empaquetado (sin efectos al importarla) de la Edge Function `send-alertas` (main.ts + el código compartido de
// lib/) en un solo archivo, `index.ts`, que se puede pegar en el panel de
// Supabase o desplegar con la CLI. Uso: `npm run build:alertas`.
// Un test (lib/alertasBundle.test.ts) verifica que index.ts esté al día.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

export const ENTRADA = fileURLToPath(new URL("../supabase/functions/send-alertas/main.ts", import.meta.url));
export const SALIDA = fileURLToPath(new URL("../supabase/functions/send-alertas/index.ts", import.meta.url));

const BANNER =
  "// GENERADO por `npm run build:alertas` desde main.ts y lib/. No lo edites a mano.\n" +
  "// deno-lint-ignore-file\n// @ts-nocheck\n";

/** `extra` pisa opciones de esbuild (los tests cambian los `npm:` por dobles). */
export async function empaquetar(extra = {}) {
  const r = await build({
    entryPoints: [ENTRADA],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    mainFields: ["module", "main"],
    external: ["npm:*"],
    banner: { js: BANNER },
    legalComments: "none",
    logLevel: "silent",
    ...extra,
  });
  return r.outputFiles[0].text;
}

