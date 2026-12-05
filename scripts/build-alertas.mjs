// Empaqueta la Edge Function `send-alertas` (main.ts + el código compartido de
// lib/) en un solo archivo, `index.ts`, que se puede pegar en el panel de
// Supabase o desplegar con la CLI. Uso: `npm run build:alertas`.
// Un test (lib/alertasBundle.test.ts) verifica que index.ts esté al día.
import { writeFileSync } from "node:fs";
import { empaquetar, SALIDA } from "./empaquetar-alertas.mjs";

writeFileSync(SALIDA, await empaquetar());
console.log("Generado", SALIDA);
