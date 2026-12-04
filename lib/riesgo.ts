import { monthKey } from "./historical";
import type { Cuenta } from "./db";
import { fechaIso, proyectarSaldo, saldoPorDia, type DatosCalendario } from "./previsiones";

/**
 * Cuánto margen queda en el mes: el punto más bajo que va a tocar el saldo, el
 * primer día en que quedaría en negativo y cuánto se puede gastar por día
 * (por encima de lo ya previsto) sin comerse los ahorros previstos ni
 * terminar en rojo. Todo en pesos y sobre el mes en curso, a partir de hoy.
 */
export interface RiesgoDelMes {
  saldoHoy: number;
  saldoFinMes: number;
  /** Saldo a fin de mes menos los ahorros previstos que faltan apartar. */
  disponible: number;
  diaMasBajo: { fecha: string; saldo: number };
  primerDiaNegativo: { fecha: string; saldo: number } | null;
  /** Días que quedan del mes contando hoy. */
  diasRestantes: number;
  /** Lo que se puede gastar por día de más sin llegar a fin de mes en rojo ni sin los ahorros; nunca negativo. */
  gastoDiarioSeguro: number;
}

export function riesgoDelMes(
  datos: DatosCalendario,
  cuentas: Cuenta[],
  hoy: Date = new Date(),
): RiesgoDelMes | null {
  const mes = monthKey(hoy);
  const dias = saldoPorDia(datos, cuentas, mes, hoy);
  const proyeccion = proyectarSaldo(datos, cuentas, mes, hoy).ARS;
  if (dias.size === 0 || !proyeccion) return null;

  const hoyIso = fechaIso(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  let masBajo: { fecha: string; saldo: number } | undefined;
  let negativo: { fecha: string; saldo: number } | null = null;
  for (const [fecha, saldo] of [...dias.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!masBajo || saldo < masBajo.saldo) masBajo = { fecha, saldo };
    if (!negativo && saldo < 0) negativo = { fecha, saldo };
  }
  if (!masBajo) return null;

  const diasRestantes = dias.size;
  const margen = Math.min(proyeccion.disponible, masBajo.saldo);
  return {
    saldoHoy: dias.get(hoyIso) ?? proyeccion.saldoActual,
    saldoFinMes: proyeccion.saldoEstimado,
    disponible: proyeccion.disponible,
    diaMasBajo: masBajo,
    primerDiaNegativo: negativo,
    diasRestantes,
    gastoDiarioSeguro: Math.max(0, Math.floor(margen / diasRestantes)),
  };
}
