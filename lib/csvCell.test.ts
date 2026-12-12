import "./test-support/entorno";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { csvCell } from "./actions";

describe("celdas del CSV exportado", () => {
  it("un texto que parece fórmula no se ejecuta en Excel", () => {
    assert.equal(csvCell("=HYPERLINK(\"http://x\")"), "\"'=HYPERLINK(\"\"http://x\"\")\"");
    assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
    assert.equal(csvCell("+54 9"), "'+54 9");
  });

  it("los números y los textos comunes quedan igual", () => {
    assert.equal(csvCell(-1500), "-1500");
    assert.equal(csvCell("nafta, ypf"), "\"nafta, ypf\"");
    assert.equal(csvCell("comida"), "comida");
    assert.equal(csvCell(null), "");
  });
});
