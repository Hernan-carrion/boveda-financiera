import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

describe("las políticas de seguridad de la nube no dejan ver los datos de otros", () => {
  for (const f of ["supabase_sync_schema.sql", "supabase_multiusuario.sql"]) {
    test(`${f} no crea políticas abiertas (using true)`, () => {
      const creadas = sql(f)
        .split("\n")
        .filter((l) => /create policy/i.test(l) || /using \(true\)/i.test(l));
      for (const l of creadas) assert.doesNotMatch(l, /using \(true\)/i, l);
      assert.doesNotMatch(sql(f), /create policy "boveda_rw"/i);
    });
  }

  test("el esquema sólo crea la política por usuario", () => {
    assert.match(sql("supabase_sync_schema.sql"), /create policy "usuario_propio"[\s\S]*user_id = auth\.uid\(\)/);
  });

  test("la migración borra cualquier otra política existente", () => {
    assert.match(sql("supabase_multiusuario.sql"), /from pg_policies/);
  });
});
