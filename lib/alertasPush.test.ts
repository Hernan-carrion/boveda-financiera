import { describe, test, it } from "node:test";
import assert from "node:assert/strict";
import type { Cuenta, Prevision, Transaccion } from "./db.ts";
import { CLAVE_PUSH_ALERTA_SALDO, CLAVE_PUSH_CIERRE_DIA } from "./clavesConfig.ts";
import { agruparSuscripcionesPorUsuario, armarContexto, avisoCierreDelDia, avisoSaldoEnRiesgo, desdeMovimientos, sinNulos, type FilasServidor } from "./alertasPush.ts";

// 10/12/2026 23:30 en Argentina = 11/12 02:30 UTC: el servidor está en "mañana" y la app en "hoy".
const AHORA = Date.parse("2026-12-11T02:30:00Z");

const cuenta = (saldo: number): Cuenta => ({ id: 2, nombre: "Mercado Pago", tipo: "digital", moneda: "ARS", saldo }) as Cuenta;
const prev = (extra: Partial<Prevision>): Prevision =>
  ({ id: 1, tipo: "gasto", titulo: "Alquiler", fecha: "2026-12-20", monto: 100, moneda: "ARS", repetir: "ninguna", cumplida: false, ...extra }) as Prevision;
const tx = (fecha: string, extra: Partial<Transaccion> = {}): Transaccion =>
  ({ id: 1, cuenta_id: 2, tipo: "egreso", monto: 5000, moneda: "ARS", categoria: "Comida", descripcion: "x", fecha, ...extra }) as Transaccion;

const filas = (extra: Partial<FilasServidor> = {}): FilasServidor => ({
  cuentas: [cuenta(100000)],
  transacciones: [],
  previsiones: [],
  suscripciones: [],
  tarjetas: [],
  deudas_tarjetas: [],
  configuracion: [],
  dias_trabajados: [],
  ...extra,
});

describe("aviso de saldo en riesgo", () => {
  test("avisa el primer día en rojo y cuánto se puede gastar", () => {
    const c = armarContexto(filas({ cuentas: [cuenta(1000)], previsiones: [prev({ monto: 5_000_000 })] }), AHORA);
    const a = avisoSaldoEnRiesgo(c);
    assert.ok(a);
    assert.equal(a.title, "⚠️ Saldo en riesgo");
    assert.match(a.body, /El 20\/12 quedarías en -\$/);
    assert.match(a.body, /No hay margen/);
    assert.equal(a.url, "/calendario/");
  });

  test("sin riesgo no avisa", () => {
    assert.equal(avisoSaldoEnRiesgo(armarContexto(filas({ previsiones: [prev({ monto: 500 })] }), AHORA)), null);
  });

  test("se puede apagar desde la configuración", () => {
    const f = filas({
      cuentas: [cuenta(1000)],
      previsiones: [prev({ monto: 5_000_000 })],
      configuracion: [{ clave: CLAVE_PUSH_ALERTA_SALDO, valor: "0" }],
    });
    assert.equal(avisoSaldoEnRiesgo(armarContexto(f, AHORA)), null);
  });
});

describe("aviso del cierre del día", () => {
  test("cuenta los movimientos de HOY en Argentina aunque en UTC ya sea mañana", () => {
    const c = armarContexto(
      filas({
        transacciones: [
          tx("2026-12-11T01:30:00Z"), // 22:30 del 10/12 en Argentina: es de hoy
          tx("2026-12-11T00:30:00Z", { monto: 1000 }), // 21:30 del 10: de hoy
          tx("2026-12-10T02:00:00Z", { monto: 99999 }), // 23:00 del 9/12: de ayer
        ],
      }),
      AHORA,
    );
    const a = avisoCierreDelDia(c);
    assert.ok(a);
    assert.equal(a.title, "🌙 Cierre del día");
    assert.match(a.body, /gastaste \$6\.000/);
    assert.equal(a.url, "/hoy/");
  });

  test("sin movimientos pregunta si hubo gastos", () => {
    assert.match(avisoCierreDelDia(armarContexto(filas(), AHORA))!.body, /no cargaste movimientos/);
  });

  test("lista lo previsto que quedó sin cumplir", () => {
    const f = filas({ previsiones: [prev({ fecha: "2026-12-10", titulo: "Luz" }), prev({ id: 2, fecha: "2026-12-09", titulo: "Gas" })] });
    const a = avisoCierreDelDia(armarContexto(f, AHORA))!;
    assert.match(a.body, /Quedan 2 previstos sin cumplir \(.*(Luz|Gas)/);
  });

  test("lo ya cumplido no es pendiente", () => {
    const f = filas({ previsiones: [prev({ fecha: "2026-12-10", cumplida: true })] });
    assert.doesNotMatch(avisoCierreDelDia(armarContexto(f, AHORA))!.body, /Quedan/);
  });

  test("se puede apagar desde la configuración", () => {
    const f = filas({ configuracion: [{ clave: CLAVE_PUSH_CIERRE_DIA, valor: "0" }] });
    assert.equal(avisoCierreDelDia(armarContexto(f, AHORA)), null);
  });
});

describe("armado", () => {
  test("los null de Postgres se vuelven 'sin dato'", () => {
    assert.deepEqual(sinNulos({ a: 1, b: null, c: "x" }), { a: 1, c: "x" });
    const f = filas({ previsiones: [{ ...prev({}), nota: null, cumplidas_meses: null } as unknown as Prevision] });
    const c = armarContexto(f, AHORA);
    assert.equal("nota" in c.datos.previsiones[0], false);
  });

  test("trae los movimientos desde el inicio del arrastre del sueldo, con un día de margen", () => {
    const sin = desdeMovimientos([], AHORA);
    const con = desdeMovimientos([{ clave: "sueldo_diario_arrastre_desde", valor: "2026-12-01" }], AHORA);
    assert.ok(con < sin);
    assert.ok(Date.parse(sin) <= AHORA);
  });
});

describe("avisos push por usuario", () => {
  const sub = (id: number, user_id: string) => ({ id, user_id, endpoint: `e${id}`, p256dh: "p", auth: "a" });

  it("agrupa los dispositivos de cada usuario por separado", () => {
    const g = agruparSuscripcionesPorUsuario([sub(1, "A"), sub(2, "B"), sub(3, "A")]);
    assert.deepEqual([...g.keys()], ["A", "B"]);
    assert.deepEqual(g.get("A")?.map((x) => x.id), [1, 3]);
    assert.deepEqual(g.get("B")?.map((x) => x.id), [2]);
  });

  it("ignora suscripciones sin dueño y no inventa usuarios", () => {
    const g = agruparSuscripcionesPorUsuario([sub(1, ""), sub(2, "B")]);
    assert.deepEqual([...g.keys()], ["B"]);
    assert.equal(agruparSuscripcionesPorUsuario([]).size, 0);
  });
});
