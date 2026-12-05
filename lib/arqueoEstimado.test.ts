import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { saldoCuentaParaEstimado } from "./arqueo";

describe("saldoCuentaParaEstimado", () => {
  test("sube la cuenta lo que falta para llegar al estimado pedido", () => {
    // MP 101.800 y el estimado de hoy da 100.000: para llegar a 110.000 hay que sumar 10.000.
    assert.equal(saldoCuentaParaEstimado(101800, 100000, 110000), 111800);
  });
  test("baja la cuenta si el estimado ya se pasa", () => {
    assert.equal(saldoCuentaParaEstimado(101800, 120000, 110000), 91800);
  });
  test("si ya coincide no cambia nada", () => {
    assert.equal(saldoCuentaParaEstimado(50000, 110000, 110000), 50000);
  });
  test("redondea a centavos", () => {
    assert.equal(saldoCuentaParaEstimado(0.1, 0.2, 0.3), 0.2);
  });
});
