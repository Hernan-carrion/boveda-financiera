import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { esPaginaPublica } from "./legal";

describe("páginas que se ven sin cuenta", () => {
  it("acceso, privacidad y términos, con o sin barra final y con prefijo de GitHub Pages", () => {
    for (const ruta of ["/acceso", "/acceso/", "/legal/privacidad/", "/boveda-financiera/legal/terminos"]) {
      assert.equal(esPaginaPublica(ruta), true, ruta);
    }
  });

  it("el resto pide cuenta", () => {
    for (const ruta of ["/", "/movimientos/", "/legal/", "/acceso/otra"]) {
      assert.equal(esPaginaPublica(ruta), false, ruta);
    }
  });
});
