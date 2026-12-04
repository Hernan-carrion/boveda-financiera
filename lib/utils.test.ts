import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { abreviarMonto, cn, formatFecha, formatMoneda, formatMonedaCompact, formatPct, periodoActual } from "./utils.ts";

// Intl usa espacios no separables entre el símbolo y el número.
const plano = (s: string) => s.replace(/\s/g, " ");

describe("formatMoneda", () => {
  test("pesos con separador de miles, coma decimal y dos decimales", () => {
    assert.equal(plano(formatMoneda(1234567.5, "ARS")), "$ 1.234.567,50");
  });
  test("dólares llevan su propio símbolo", () => {
    assert.match(plano(formatMoneda(10, "USD")), /US\$|USD/);
  });
  test("un valor ausente se muestra como cero", () => {
    assert.equal(plano(formatMoneda(undefined as unknown as number, "ARS")), "$ 0,00");
  });
});

describe("formatMonedaCompact", () => {
  test("no muestra decimales", () => {
    assert.equal(plano(formatMonedaCompact(1234567.89, "ARS")), "$ 1.234.568");
  });
});

describe("abreviarMonto (para celdas chicas)", () => {
  test("menos de mil queda entero", () => {
    assert.equal(abreviarMonto(0), "0");
    assert.equal(abreviarMonto(850), "850");
    assert.equal(abreviarMonto(999), "999");
  });
  test("miles en k, con un decimal si hace falta", () => {
    assert.equal(abreviarMonto(48500), "48,5k");
    assert.equal(abreviarMonto(1000), "1k");
    assert.equal(abreviarMonto(12300), "12,3k");
    assert.equal(abreviarMonto(88500), "88,5k");
  });
  test("desde 100 mil no lleva decimales", () => {
    assert.equal(abreviarMonto(960000), "960k");
    assert.equal(abreviarMonto(123456), "123k");
  });
  test("millones en M con hasta dos decimales", () => {
    assert.equal(abreviarMonto(1000000), "1M");
    assert.equal(abreviarMonto(1240000), "1,24M");
    assert.equal(abreviarMonto(1200000), "1,2M");
    assert.equal(abreviarMonto(12500000), "12,5M");
  });
  test("negativos con signo menos", () => {
    assert.equal(abreviarMonto(-2500), "−2,5k");
    assert.equal(abreviarMonto(-300), "−300");
    assert.equal(abreviarMonto(-1500000), "−1,5M");
  });
  test("no redondea hacia arriba un valor que cambia de unidad", () => {
    assert.equal(abreviarMonto(999999), "1M");
    assert.equal(abreviarMonto(999500), "1M");
  });
  test("valores raros caen en 0", () => {
    assert.equal(abreviarMonto(Number.NaN), "0");
    assert.equal(abreviarMonto(Number.POSITIVE_INFINITY), "0");
  });
});

describe("formatPct", () => {
  test("lleva signo explícito", () => {
    assert.equal(formatPct(12.34), "+12.3%");
    assert.equal(formatPct(-4), "−4.0%");
    assert.equal(formatPct(0), "0.0%");
  });
  test("respeta los decimales pedidos", () => {
    assert.equal(formatPct(5, 0), "+5%");
    assert.equal(formatPct(1.005, 2), "+1.00%");
  });
  test("un valor no finito se muestra como 0", () => {
    assert.equal(formatPct(Number.NaN), "0.0%");
    assert.equal(formatPct(Number.POSITIVE_INFINITY), "0.0%");
  });
});

describe("formatFecha", () => {
  test("una fecha inválida se muestra como raya", () => {
    assert.equal(formatFecha("no-es-fecha"), "—");
  });
  test("da día, mes en español, año y hora", () => {
    assert.equal(formatFecha(new Date(2026, 11, 5, 14, 30)), "05 dic 2026 · 14:30");
  });
  test("acepta un string ISO", () => {
    assert.match(formatFecha(new Date(2026, 0, 2, 9, 5).toISOString()), /^02 ene 2026 · 09:05$/);
  });
});

describe("periodoActual", () => {
  test("da 'yyyy-MM' de la fecha, con mes de dos dígitos", () => {
    assert.equal(periodoActual(new Date(2026, 0, 31)), "2026-01");
    assert.equal(periodoActual(new Date(2026, 11, 1)), "2026-12");
  });
});

describe("cn", () => {
  test("une clases, ignora las falsas y resuelve conflictos de Tailwind", () => {
    assert.equal(cn("p-2", false && "x", undefined, "text-sm"), "p-2 text-sm");
    assert.equal(cn("p-2", "p-4"), "p-4");
  });
});
