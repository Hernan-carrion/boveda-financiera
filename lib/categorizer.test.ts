import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  CATEGORIAS_DESEO,
  CATEGORIAS_DISPONIBLES,
  CATEGORIAS_EGRESO,
  CATEGORIAS_NECESIDAD,
  procesarTextoGasto,
} from "./categorizer.ts";

const p = procesarTextoGasto;

describe("procesarTextoGasto: monto", () => {
  test("entero simple", () => assert.equal(p("nafta 5000").monto, 5000));
  test("con k: 20k, 20 k y 1,5k", () => {
    assert.equal(p("sueldo 20k").monto, 20000);
    assert.equal(p("sueldo 20 k").monto, 20000);
    assert.equal(p("regalo 1,5k").monto, 1500);
  });
  test("formato es-AR: punto de miles y coma decimal", () => {
    assert.equal(p("super 1.500,50").monto, 1500.5);
    assert.equal(p("super 1.500").monto, 1500);
    assert.equal(p("super 12.345.678").monto, 12345678);
  });
  test("decimales con punto o con coma", () => {
    assert.equal(p("kiosco 1500.50").monto, 1500.5);
    assert.equal(p("kiosco 99,9").monto, 99.9);
  });
  test("un punto final de oración no ensucia el monto", () => {
    assert.equal(p("gaste 300.").monto, 300);
  });
  test("sin número el monto es 0", () => {
    assert.equal(p("nafta").monto, 0);
    assert.equal(p("").monto, 0);
  });
  test("toma el primer número del texto", () => {
    assert.equal(p("cargue 5000 de nafta y 200 de agua").monto, 5000);
  });
});

describe("procesarTextoGasto: cuenta y moneda", () => {
  test("por defecto es Efectivo Pesos en ARS", () => {
    const r = p("pan 500");
    assert.deepEqual([r.cuenta, r.moneda], ["Efectivo Pesos", "ARS"]);
  });
  test("mp, qr y transferencia van a Mercado Pago", () => {
    for (const t of ["nafta 5000 con mp", "cena 8000 qr", "alquiler 90000 transferencia"]) {
      assert.equal(p(t).cuenta, "Mercado Pago", t);
    }
  });
  test("dólares pasa a Efectivo Dólares en USD", () => {
    const r = p("compre 100 dolares");
    assert.deepEqual([r.cuenta, r.moneda], ["Efectivo Dólares", "USD"]);
  });
  test("'mp' sólo cuenta como palabra entera: 'compre' no es Mercado Pago", () => {
    assert.equal(p("compre pan 500").cuenta, "Efectivo Pesos");
  });
});

describe("procesarTextoGasto: tipo", () => {
  test("por defecto es un egreso", () => assert.equal(p("nafta 5000").tipo, "egreso"));
  test("cobros e ingresos", () => {
    for (const t of ["cobre 5000", "sueldo 800k", "me pagaron 3000"]) {
      assert.equal(p(t).tipo, "ingreso", t);
    }
  });
  test("préstamos y devoluciones", () => {
    assert.equal(p("preste 10000 a juan").tipo, "prestamo");
    assert.equal(p("me devolvio 5000").tipo, "devolucion");
  });
  test("las tildes no importan", () => {
    assert.equal(p("PRESTÉ 2000").tipo, "prestamo");
    assert.equal(p("Cobré 700").tipo, "ingreso");
  });
});

describe("procesarTextoGasto: categoría", () => {
  const casos: [string, string][] = [
    ["cargue 5000 de nafta en la ypf con mp", "Vehículo"],
    ["casco nuevo 40000", "Moto"],
    ["soldador 8000", "Herramientas/Trabajo"],
    ["gym 12000", "Deporte/Ocio"],
    ["cine 4000", "Salidas"],
    ["super 20000", "Comida"],
    ["cigarrillos 3000", "Kiosco"],
    ["ramo de flores 6000", "Regalos"],
    ["garrafa 9000", "Hogar"],
  ];
  for (const [texto, categoria] of casos) {
    test(`"${texto}" → ${categoria}`, () => assert.equal(p(texto).categoria, categoria));
  }

  test("sin coincidencia: Sin categoría para un egreso, Ingresos para un cobro, Préstamos para un préstamo", () => {
    assert.equal(p("cosa rara 100").categoria, "Sin categoría");
    assert.equal(p("cobre 100").categoria, "Ingresos");
    assert.equal(p("preste 100").categoria, "Préstamos");
    assert.equal(p("me devolvio 100").categoria, "Préstamos");
  });
});

describe("procesarTextoGasto: reintegrable y texto", () => {
  test("un egreso con palabras de reintegro se marca reintegrable", () => {
    assert.equal(p("nafta 5000 gasto laburo").reintegrable, true);
    assert.equal(p("farmacia 3000 obra social").reintegrable, true);
  });
  test("un egreso común no es reintegrable", () => {
    assert.equal(p("nafta 5000").reintegrable, false);
  });
  test("un ingreso nunca es reintegrable, aunque diga 'adelanto'", () => {
    assert.equal(p("cobre adelanto 5000").reintegrable, false);
  });
  test("conserva el texto original y la descripción sin espacios de más", () => {
    const r = p("  nafta 5000  ");
    assert.equal(r.textoOriginal, "  nafta 5000  ");
    assert.equal(r.descripcion, "nafta 5000");
  });
  test("tolera null y undefined sin romper", () => {
    assert.equal(p(undefined as unknown as string).monto, 0);
    assert.equal(p(null as unknown as string).descripcion, "");
  });
});

describe("listas de categorías", () => {
  test("necesidades y deseos no se pisan y todas son categorías de egreso", () => {
    const comunes = CATEGORIAS_NECESIDAD.filter((c) => CATEGORIAS_DESEO.includes(c));
    assert.deepEqual(comunes, []);
    for (const c of [...CATEGORIAS_NECESIDAD, ...CATEGORIAS_DESEO]) {
      assert.ok(CATEGORIAS_EGRESO.includes(c), `${c} falta en CATEGORIAS_EGRESO`);
    }
  });
  test("toda categoría de egreso está clasificada como necesidad o deseo (cuenta en la regla 50/30/20)", () => {
    for (const c of CATEGORIAS_EGRESO) {
      assert.ok(
        CATEGORIAS_NECESIDAD.includes(c) || CATEGORIAS_DESEO.includes(c),
        `${c} no está ni en necesidades ni en deseos`,
      );
    }
  });
  test("toda categoría de egreso está entre las disponibles, y no hay repetidas", () => {
    for (const c of CATEGORIAS_EGRESO) assert.ok(CATEGORIAS_DISPONIBLES.includes(c), c);
    assert.equal(new Set(CATEGORIAS_DISPONIBLES).size, CATEGORIAS_DISPONIBLES.length);
  });
  test("toda categoría que el motor puede devolver existe en la lista de disponibles", () => {
    const textos = ["nafta 1", "casco 1", "soldador 1", "gym 1", "cine 1", "super 1", "kiosco 1", "regalo 1", "gas 1", "cobre 1", "preste 1", "x 1"];
    for (const t of textos) assert.ok(CATEGORIAS_DISPONIBLES.includes(p(t).categoria), t);
  });
});
