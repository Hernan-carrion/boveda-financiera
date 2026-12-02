import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  conciliarContadores,
  estadoDeuda,
  filasAPullear,
  filasAPushear,
  filasIguales,
  resolverClavesUnicas,
  resolverSaldo,
  type FilaSync,
} from "./syncMerge.ts";

const fila = (id: number, last_updated: string | null, extra: Record<string, unknown> = {}): FilaSync => ({
  id,
  last_updated,
  ...extra,
});
const mapa = (...filas: FilaSync[]) => new Map(filas.map((f) => [f.id as number, f]));

test("pull: aplica filas nuevas y más nuevas, ignora las más viejas", () => {
  const locales = mapa(fila(1, "2026-10-13T10:00:00Z"), fila(2, "2026-10-13T12:00:00Z"));
  const nube = [
    fila(1, "2026-10-13T11:00:00Z"), // nube más nueva
    fila(2, "2026-10-13T09:00:00Z"), // nube más vieja: el dispositivo tiene un cambio sin subir
    fila(3, "2026-10-13T08:00:00Z"), // no existe acá
  ];
  assert.deepEqual(filasAPullear(locales, nube).map((f) => f.id), [1, 3]);
});

test("pull: empate de timestamp con contenido distinto lo gana la nube; idéntico no se reescribe", () => {
  const locales = mapa(fila(1, "T", { saldo: 10 }), fila(2, "T", { saldo: 5 }));
  const nube = [fila(1, "T", { saldo: 99 }), fila(2, "T", { saldo: 5 })];
  assert.deepEqual(filasAPullear(locales, nube).map((f) => f.id), [1]);
});

test("pull forzado aplica todo", () => {
  const locales = mapa(fila(1, "2026-10-13T12:00:00Z"));
  assert.equal(filasAPullear(locales, [fila(1, "2026-10-13T09:00:00Z")], true).length, 1);
});

test("push: sólo sube lo que no está en la nube o es estrictamente más nuevo", () => {
  const nube = new Map<number, string | null>([
    [1, "2026-10-13T10:00:00Z"],
    [2, "2026-10-13T10:00:00Z"],
    [3, "2026-10-13T10:00:00Z"],
  ]);
  const locales = [
    fila(1, "2026-10-13T09:00:00Z"), // vieja: no pisa a la nube
    fila(2, "2026-10-13T10:00:00Z"), // empate: no se sube
    fila(3, "2026-10-13T11:00:00Z"), // nueva
    fila(4, "2026-10-01T00:00:00Z"), // no existe en la nube
  ];
  assert.deepEqual(filasAPushear(locales, nube).map((f) => f.id), [3, 4]);
});

test("push: una fila sin timestamp sólo se sube si la nube no la tiene", () => {
  const nube = new Map<number, string | null>([[1, "2026-10-13T10:00:00Z"]]);
  assert.deepEqual(filasAPushear([fila(1, null), fila(2, null)], nube).map((f) => f.id), [2]);
});

test("filasIguales ignora el orden de claves y los null/undefined", () => {
  assert.ok(filasIguales({ id: 1, a: 1, b: 2 }, { b: 2, id: 1, a: 1, c: null }));
  assert.ok(!filasIguales({ id: 1, a: 1 }, { id: 1, a: 2 }));
});

test("saldo: sin diferencias no hace nada", () => {
  assert.deepEqual(resolverSaldo(100, 100, 50), { saldo: 100, accion: "nada" });
});

test("saldo: sólo cambió la nube -> bajar", () => {
  assert.deepEqual(resolverSaldo(100, 150, 100), { saldo: 150, accion: "bajar" });
});

test("saldo: sólo cambió el dispositivo -> subir", () => {
  assert.deepEqual(resolverSaldo(130, 100, 100), { saldo: 130, accion: "subir" });
});

test("saldo: sin punto en común conocido se decide por fecha", () => {
  assert.equal(resolverSaldo(130, 100, undefined).accion, "fecha");
});

test("saldo: caso real de Mercado Pago — el sueldo cargado en otro dispositivo no se pierde", () => {
  // El celu estaba desactualizado: base $25.388 (lo último que sincronizó).
  // Otro dispositivo cargó un sueldo de +$37.500 -> nube $62.888.
  // El celu corrige la devolución a Daniel (+$1.800) sobre su saldo viejo -> $27.188.
  const r = resolverSaldo(27188, 62888, 25388);
  assert.equal(r.accion, "ambos");
  assert.equal(r.saldo, 64688); // 62.888 + 1.800: se conservan los dos cambios

  // Después elimina el movimiento (+$200): ya sincronizó, la base es $64.688.
  assert.deepEqual(resolverSaldo(64888, 64688, 64688), { saldo: 64888, accion: "subir" });
});

test("saldo: redondea a centavos", () => {
  assert.equal(resolverSaldo(100.1, 200.2, 100).saldo, 200.3);
});

describe("conciliarContadores", () => {
  const campos = ["monto_total", "monto_pagado"];
  const fila = (monto_total: number, monto_pagado: number) => ({ id: 1, monto_total, monto_pagado });
  const bases = (t: number | undefined, p: number | undefined) => (c: string) => (c === "monto_total" ? t : p);

  test("iguales: nada", () => {
    assert.equal(conciliarContadores(fila(100, 10), fila(100, 10), campos, bases(100, 10)).accion, "nada");
  });

  test("sólo cambió la nube en un campo: bajar", () => {
    const r = conciliarContadores(fila(100, 10), fila(100, 40), campos, bases(100, 10));
    assert.deepEqual([r.accion, r.valores], ["bajar", { monto_total: 100, monto_pagado: 40 }]);
  });

  test("sólo cambió este dispositivo: subir", () => {
    assert.equal(conciliarContadores(fila(160, 10), fila(100, 10), campos, bases(100, 10)).accion, "subir");
  });

  test("los dos agregaron una cuota al mismo resumen: se suman las dos", () => {
    const r = conciliarContadores(fila(130, 0), fila(150, 0), campos, bases(100, 0));
    assert.deepEqual([r.accion, r.valores.monto_total], ["ambos", 180]);
  });

  test("cada lado movió un campo distinto: se conserva cada cambio (total de la nube, pagado local)", () => {
    const r = conciliarContadores(fila(100, 40), fila(150, 10), campos, bases(100, 10));
    assert.deepEqual([r.accion, r.valores], ["ambos", { monto_total: 150, monto_pagado: 40 }]);
  });

  test("sin punto en común en algún campo decide la fecha", () => {
    assert.equal(conciliarContadores(fila(130, 10), fila(150, 10), campos, bases(undefined, 10)).accion, "fecha");
  });
});

describe("estadoDeuda", () => {
  test("pendiente, parcial y pagada", () => {
    assert.equal(estadoDeuda(100, 0), "pendiente");
    assert.equal(estadoDeuda(100, 40), "parcial");
    assert.equal(estadoDeuda(100, 100), "pagada");
    assert.equal(estadoDeuda(100, 120), "pagada");
  });
});

describe("resolverClavesUnicas", () => {
  const dia = (id: number, fecha: string, last_updated: string, turno = "completo") => ({ id, fecha, turno, last_updated });
  const mapa = (...filas: ReturnType<typeof dia>[]) => new Map(filas.map((f) => [f.id, f]));
  const resolver = (locales: ReturnType<typeof mapa>, nube: ReturnType<typeof dia>[], forzar = false) =>
    resolverClavesUnicas(["fecha"], locales, nube, nube.filter((n) => !locales.has(n.id)), forzar);

  test("sin choques todo se aplica tal cual", () => {
    const r = resolver(mapa(dia(1, "2026-12-01", "2026-12-01T10:00")), [dia(2, "2026-12-02", "2026-12-02T10:00")]);
    assert.deepEqual([r.aplicar.map((f) => f.id), r.borrarLocales, r.reasignar], [[2], [], []]);
  });

  test("misma fecha con otro id y la nube más nueva: se borra la local y se aplica la de la nube", () => {
    const r = resolver(mapa(dia(1, "2026-12-01", "2026-12-01T10:00")), [dia(9, "2026-12-01", "2026-12-01T12:00", "medio")]);
    assert.deepEqual([r.aplicar.map((f) => f.id), r.borrarLocales, r.reasignar.length], [[9], [1], 0]);
  });

  test("misma fecha, empate de timestamp: gana la nube (todos convergen a su id)", () => {
    const r = resolver(mapa(dia(1, "2026-12-01", "2026-12-01T10:00")), [dia(9, "2026-12-01", "2026-12-01T10:00")]);
    assert.deepEqual([r.aplicar.map((f) => f.id), r.borrarLocales], [[9], [1]]);
  });

  test("misma fecha y la local es más nueva: adopta el id de la nube y no se aplica la de la nube", () => {
    const r = resolver(mapa(dia(1, "2026-12-01", "2026-12-01T15:00", "medio")), [dia(9, "2026-12-01", "2026-12-01T10:00")]);
    assert.deepEqual(r.aplicar, []);
    assert.deepEqual(r.borrarLocales, []);
    assert.deepEqual(r.reasignar, [{ desde: 1, fila: dia(9, "2026-12-01", "2026-12-01T15:00", "medio") }]);
  });

  test("forzar: la nube siempre gana, aunque la local sea más nueva", () => {
    const r = resolver(mapa(dia(1, "2026-12-01", "2030-01-01T00:00")), [dia(9, "2026-12-01", "2026-12-01T10:00")], true);
    assert.deepEqual([r.aplicar.map((f) => f.id), r.borrarLocales], [[9], [1]]);
  });

  test("la nube con dos filas de la misma clave se reduce a la más nueva (empate: menor id)", () => {
    const nube = [dia(5, "2026-12-01", "2026-12-01T10:00"), dia(3, "2026-12-01", "2026-12-01T10:00"), dia(7, "2026-12-01", "2026-12-01T09:00")];
    const r = resolver(mapa(), nube);
    assert.deepEqual(r.aplicar.map((f) => f.id), [3]);
  });

  test("clave compuesta (hábito + fecha) y filas con campos sin completar", () => {
    const marca = (id: number, habito_id: number | undefined, fecha: string, last_updated: string) => ({ id, habito_id, fecha, last_updated });
    const locales = new Map([[1, marca(1, 4, "2026-12-01", "2026-12-01T10:00")]]);
    const nube = [marca(8, 4, "2026-12-01", "2026-12-01T11:00"), marca(9, 5, "2026-12-01", "2026-12-01T11:00"), marca(10, undefined, "2026-12-01", "x")];
    const r = resolverClavesUnicas(["habito_id", "fecha"], locales, nube, nube);
    assert.deepEqual(r.aplicar.map((f) => f.id as number).sort((a, b) => a - b), [8, 9, 10]);
    assert.deepEqual(r.borrarLocales, [1]);
  });
});
