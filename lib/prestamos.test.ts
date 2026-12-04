import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Prestamo } from "./db.ts";
import { montoDevuelto, montoRestante } from "./prestamos.ts";
import { analizarVolatilidad } from "./fx.ts";

const prestamo = (extra: Partial<Prestamo>): Prestamo => ({
  id: 1,
  persona: "Juan",
  tipo: "otorgado",
  monto: 1000,
  moneda: "USD",
  estado: "abierto",
  fecha_prestamo: "2026-12-01T12:00:00.000Z",
  ...extra,
});

const pago = (monto: number, cotizacion?: number) => ({
  fecha: "2026-12-10T12:00:00.000Z",
  monto,
  cotizacion,
});

describe("montoDevuelto / montoRestante", () => {
  test("un préstamo abierto sin devoluciones: nada devuelto, todo por devolver", () => {
    const p = prestamo({});
    assert.equal(montoDevuelto(p), 0);
    assert.equal(montoRestante(p), 1000);
  });

  test("suma las devoluciones parciales", () => {
    const p = prestamo({ devoluciones: [pago(300), pago(200)] });
    assert.equal(montoDevuelto(p), 500);
    assert.equal(montoRestante(p), 500);
  });

  test("redondea a centavos (sin errores de coma flotante)", () => {
    const p = prestamo({ monto: 1, devoluciones: [pago(0.1), pago(0.2)] });
    assert.equal(montoDevuelto(p), 0.3);
    assert.equal(montoRestante(p), 0.7);
  });

  test("un préstamo viejo 'devuelto' (sin devoluciones) cuenta como devuelto completo", () => {
    const p = prestamo({ estado: "devuelto" });
    assert.equal(montoDevuelto(p), 1000);
    assert.equal(montoRestante(p), 0);
  });

  test("un estado viejo 'saldado' también cuenta como devuelto completo", () => {
    const p = prestamo({ estado: "saldado" as unknown as Prestamo["estado"] });
    assert.equal(montoDevuelto(p), 1000);
  });

  test("devolver de más nunca deja un restante negativo", () => {
    assert.equal(montoRestante(prestamo({ devoluciones: [pago(1500)] })), 0);
  });
});

describe("analizarVolatilidad", () => {
  test("sin cotización de origen no hay análisis", () => {
    assert.equal(analizarVolatilidad(prestamo({ cotizacion_cierre: 1200 })), null);
    assert.equal(analizarVolatilidad(prestamo({ cotizacion_origen: 0, cotizacion_cierre: 1200 })), null);
    assert.equal(analizarVolatilidad(prestamo({ cotizacion_origen: null, cotizacion_cierre: 1200 })), null);
  });

  test("sin cotización de cierre ni pagos con cotización tampoco", () => {
    assert.equal(analizarVolatilidad(prestamo({ cotizacion_origen: 1000 })), null);
  });

  test("prestado (otorgado): si el dólar sube, perdés poder adquisitivo", () => {
    const v = analizarVolatilidad(prestamo({ cotizacion_origen: 1000, cotizacion_cierre: 1200 }));
    assert.ok(v);
    assert.equal(v.diferenciaBruta, 200000);
    assert.equal(v.impacto, -200000);
    assert.equal(v.subioDolar, true);
    assert.equal(v.aFavor, false);
    assert.equal(v.variacionPct, 20);
  });

  test("recibido (me prestaron): si el dólar sube, te favorece", () => {
    const v = analizarVolatilidad(
      prestamo({ tipo: "recibido", cotizacion_origen: 1000, cotizacion_cierre: 1200 }),
    );
    assert.ok(v);
    assert.equal(v.impacto, 200000);
    assert.equal(v.aFavor, true);
  });

  test("si el dólar baja, otorgado gana y recibido pierde", () => {
    const base = { cotizacion_origen: 1000, cotizacion_cierre: 800 };
    const otorgado = analizarVolatilidad(prestamo(base));
    const recibido = analizarVolatilidad(prestamo({ ...base, tipo: "recibido" }));
    assert.equal(otorgado?.subioDolar, false);
    assert.equal(otorgado?.aFavor, true);
    assert.equal(recibido?.aFavor, false);
  });

  test("con pagos parciales usa el promedio ponderado por monto de sus cotizaciones", () => {
    const v = analizarVolatilidad(
      prestamo({
        cotizacion_origen: 1000,
        devoluciones: [pago(300, 1100), pago(700, 1300)],
      }),
    );
    assert.ok(v);
    assert.equal(v.cierre, 1240); // (300*1100 + 700*1300) / 1000
    assert.equal(v.diferenciaBruta, 1000 * 1240 - 1000 * 1000);
  });

  test("un pago sin cotización no entra en el promedio", () => {
    const v = analizarVolatilidad(
      prestamo({
        cotizacion_origen: 1000,
        devoluciones: [pago(500), pago(500, 1200)],
      }),
    );
    assert.equal(v?.cierre, 1200);
    assert.equal(v?.diferenciaBruta, 500 * 1200 - 500 * 1000);
  });
});
