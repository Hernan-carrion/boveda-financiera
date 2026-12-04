import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { buscarSeccion, configLink, navGroups } from "./nav.ts";

const todos = [...navGroups.flatMap((g) => g.links), configLink];

describe("menú de navegación", () => {
  test("cada link apunta a una página que existe en app/", () => {
    for (const { href } of todos) {
      const pagina = href === "/" ? join("app", "page.tsx") : join("app", href, "page.tsx");
      assert.ok(existsSync(pagina), `${href} no tiene ${pagina}`);
    }
  });

  test("no hay links repetidos y todos empiezan con /", () => {
    const hrefs = todos.map((l) => l.href);
    assert.equal(new Set(hrefs).size, hrefs.length);
    for (const h of hrefs) assert.ok(h.startsWith("/"), h);
  });

  test("cada link tiene nombre e ícono", () => {
    for (const l of todos) {
      assert.ok(l.label.trim().length > 0, l.href);
      assert.ok(l.Icon, l.href);
    }
  });

  test("hay dos pilares: Vida y Finanzas", () => {
    assert.deepEqual(navGroups.map((g) => [g.label, g.tone]), [
      ["Vida", "life"],
      ["Finanzas", "money"],
    ]);
  });
});

describe("buscarSeccion", () => {
  test("encuentra la sección y su tono", () => {
    assert.equal(buscarSeccion("/habitos").link.label, "Hábitos");
    assert.equal(buscarSeccion("/habitos").tone, "life");
    assert.equal(buscarSeccion("/calendario").tone, "money");
    assert.equal(buscarSeccion("/").link.label, "Dashboard");
  });
  test("una ruta desconocida cae en Configuración, con tono neutral", () => {
    assert.deepEqual(buscarSeccion("/no-existe"), { link: configLink, tone: "neutral" });
    assert.equal(buscarSeccion("/configuracion").tone, "neutral");
  });
});
