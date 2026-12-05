import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Prevision, Suscripcion, Transaccion } from "./db.ts";
import type { ConfigSueldoDiario, DatosCalendario } from "./previsiones.ts";
import { cierreDelDia } from "./cierreDia.ts";

const hoy = new Date(2026, 11, 4, 21, 0); // viernes 4, de noche
const datos = (extra: Partial<DatosCalendario> = {}): DatosCalendario => ({
  previsiones: [],
  suscripciones: [],
  tarjetas: [],
  deudas: [],
  ...extra,
});
const prev = (extra: Partial<Prevision>): Prevision => ({
  id: 1,
  tipo: "gasto",
  titulo: "Algo",
  fecha: "2026-12-04",
  monto: 1000,
  moneda: "ARS",
  repetir: "ninguna",
  cumplida: false,
  ...extra,
});
const tx = (extra: Partial<Transaccion>): Transaccion => ({
  id: 1,
  cuenta_id: 2,
  tipo: "egreso",
  monto: 1000,
  moneda: "ARS",
  categoria: "Comida",
  descripcion: "x",
  fecha: new Date(2026, 11, 4, 13).toISOString(),
  ...extra,
});
const sueldo: ConfigSueldoDiario = { monto: 40000, domingos: true, diasLibres: [], feriados: [], feriadosTrabajados: [] };

describe("cierreDelDia", () => {
  test("un día sin nada da todo en cero", () => {
    assert.deepEqual(cierreDelDia(datos(), [], hoy), {
      gastos: 0,
      ingresos: 0,
      cantidadMovimientos: 0,
      previstoGastos: 0,
      previstoIngresos: 0,
      pendientes: [],
    });
  });

  test("suma los gastos e ingresos cargados hoy y cuenta los movimientos", () => {
    const r = cierreDelDia(
      datos(),
      [tx({ monto: 3000 }), tx({ monto: 500 }), tx({ tipo: "ingreso", monto: 12000, categoria: "Comisiones" }), tx({ tipo: "devolucion", monto: 100 })],
      hoy,
    );
    assert.deepEqual([r.gastos, r.ingresos, r.cantidadMovimientos], [3500, 12100, 4]);
  });

  test("no cuenta otros días, eliminados, dólares, cambios de divisa, reintegrables, reintegros ni préstamos", () => {
    const r = cierreDelDia(
      datos(),
      [
        tx({ fecha: new Date(2026, 11, 3, 13).toISOString() }),
        tx({ eliminado: true }),
        tx({ moneda: "USD" }),
        tx({ categoria: "Cambio de divisa" }),
        tx({ reintegrable: true }),
        tx({ tipo: "ingreso", categoria: "Reintegros" }),
        tx({ tipo: "prestamo" }),
        tx({ fecha: "nada" }),
      ],
      hoy,
    );
    assert.deepEqual([r.gastos, r.ingresos, r.cantidadMovimientos], [0, 0, 0]);
  });

  test("lo previsto para hoy incluye el sueldo entero aunque ya se haya cobrado, y los gastos fijos del día", () => {
    const r = cierreDelDia(
      datos({
        sueldoDiario: sueldo,
        sueldoCobradoPorDia: { "2026-12-04": 40000 },
        previsiones: [prev({ id: 2, monto: 8000 }), prev({ id: 3, fecha: "2026-12-05", monto: 999 })],
      }),
      [],
      hoy,
    );
    assert.equal(r.previstoIngresos, 40000);
    assert.equal(r.previstoGastos, 8000);
  });

  test("los pendientes son lo previsto de hoy o vencido sin cumplir; no el sueldo automático ni lo futuro", () => {
    const susc: Suscripcion = {
      id: 5,
      descripcion: "Netflix",
      monto: 5000,
      moneda: "ARS",
      categoria: "Suscripciones",
      cuenta_id: 2,
      dia_cobro: 2,
      activa: true,
    };
    const r = cierreDelDia(
      datos({
        sueldoDiario: sueldo,
        suscripciones: [susc],
        previsiones: [
          prev({ id: 2, titulo: "Hoy", fecha: "2026-12-04" }),
          prev({ id: 3, titulo: "Vencido", fecha: "2026-12-01" }),
          prev({ id: 4, titulo: "Cumplido", fecha: "2026-12-04", cumplida: true }),
          prev({ id: 6, titulo: "Futuro", fecha: "2026-12-10" }),
          prev({ id: 7, titulo: "Ahorro", tipo: "ahorro", fecha: "2026-12-04" }),
          prev({ id: 8, titulo: "USD", moneda: "USD", fecha: "2026-12-04" }),
        ],
      }),
      [],
      hoy,
    );
    assert.deepEqual(r.pendientes.map((o) => o.titulo).sort(), ["Hoy", "Netflix", "Vencido"]);
  });
});
