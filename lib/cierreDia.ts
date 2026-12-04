import { CATEGORIA_CAMBIO_DIVISA } from "./categorizer";
import type { Transaccion } from "./db";
import { monthKey } from "./historical";
import {
  fechaIso,
  ocurrenciasDelMes,
  type DatosCalendario,
  type Ocurrencia,
} from "./previsiones";

/**
 * Cierre del día: lo que realmente pasó hoy (movimientos cargados, en pesos)
 * contra lo que el calendario esperaba, y lo que quedó sin cumplir. Sirve para
 * revisar el día antes de dormir y mantener el saldo real al día.
 */
export interface CierreDelDia {
  /** Gastos cargados hoy (sin cambios de divisa ni gastos reintegrables). */
  gastos: number;
  /** Ingresos cargados hoy (sin cambios de divisa ni reintegros). */
  ingresos: number;
  cantidadMovimientos: number;
  /** Gastos que el calendario tenía para hoy (cumplidos o no). */
  previstoGastos: number;
  /** Ingresos que el calendario tenía para hoy, sueldo incluido. */
  previstoIngresos: number;
  /** Gastos e ingresos previstos de hoy o de días anteriores que todavía no se cumplieron. */
  pendientes: Ocurrencia[];
}

const esDeHoy = (t: Transaccion, hoy: Date): boolean => {
  const d = new Date(t.fecha);
  return (
    !Number.isNaN(d.getTime()) &&
    d.getFullYear() === hoy.getFullYear() &&
    d.getMonth() === hoy.getMonth() &&
    d.getDate() === hoy.getDate()
  );
};

export function cierreDelDia(
  datos: DatosCalendario,
  transacciones: Transaccion[],
  hoy: Date = new Date(),
): CierreDelDia {
  const fecha = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());

  let gastos = 0;
  let ingresos = 0;
  let cantidadMovimientos = 0;
  for (const t of transacciones) {
    if (t.eliminado || t.moneda !== "ARS" || !esDeHoy(t, hoy)) continue;
    if (t.categoria === CATEGORIA_CAMBIO_DIVISA) continue;
    if (t.tipo === "egreso" && !t.reintegrable) {
      gastos += t.monto;
      cantidadMovimientos += 1;
    } else if ((t.tipo === "ingreso" || t.tipo === "devolucion") && t.categoria !== "Reintegros") {
      ingresos += t.monto;
      cantidadMovimientos += 1;
    }
  }

  // Sin descontar lo ya cobrado: se quiere lo que el calendario esperaba para hoy entero.
  const previstas = ocurrenciasDelMes({ ...datos, sueldoCobradoPorDia: undefined }, monthKey(hoy), hoy);
  let previstoGastos = 0;
  let previstoIngresos = 0;
  const pendientes: Ocurrencia[] = [];
  for (const o of previstas) {
    if (o.moneda !== "ARS" || (o.tipo !== "gasto" && o.tipo !== "ingreso")) continue;
    if (o.fecha === fecha) {
      if (o.tipo === "gasto") previstoGastos += o.monto;
      else previstoIngresos += o.monto;
    }
    // El sueldo automático de días pasados se da por cobrado: no es un pendiente.
    if (!o.cumplida && o.fecha <= fecha && o.origen !== "sueldo_diario") pendientes.push(o);
  }

  return { gastos, ingresos, cantidadMovimientos, previstoGastos, previstoIngresos, pendientes };
}
