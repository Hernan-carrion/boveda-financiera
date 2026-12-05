"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { bovedaDB, type Cuenta } from "@/lib/db";
import { FERIADOS } from "@/lib/feriados";
import { sueldoCobradoPorDia, type DatosCalendario } from "@/lib/previsiones";
import { getSueldoDiarioConfig, inicioCobrosSueldo } from "@/lib/sueldoDiario";

/**
 * Todo lo que el calendario necesita para proyectar el saldo (previsiones,
 * suscripciones, tarjetas, sueldo diario y lo ya cobrado), más las cuentas.
 * `datos` es undefined mientras carga.
 */
export function useDatosCalendario(): { datos?: DatosCalendario; cuentas?: Cuenta[] } {
  const previsiones = useLiveQuery(() => bovedaDB.previsiones.toArray(), []);
  const suscripciones = useLiveQuery(() => bovedaDB.suscripciones.toArray(), []);
  const tarjetas = useLiveQuery(() => bovedaDB.tarjetas.toArray(), []);
  const deudas = useLiveQuery(() => bovedaDB.deudas_tarjetas.toArray(), []);
  const cuentas = useLiveQuery(() => bovedaDB.cuentas.toArray(), []);
  const sueldoDiario = useLiveQuery(() => getSueldoDiarioConfig(), []);
  const cobrado = useLiveQuery(async () => {
    const hoy = new Date();
    // Con arrastre hace falta todo lo cobrado desde que empezó; si no, sólo lo de hoy.
    const desde = inicioCobrosSueldo(await getSueldoDiarioConfig(), hoy);
    return sueldoCobradoPorDia(await bovedaDB.transacciones.filter((t) => t.fecha >= desde).toArray());
  }, []);

  const datos = useMemo<DatosCalendario | undefined>(() => {
    if (!previsiones || !suscripciones || !tarjetas || !deudas || !sueldoDiario || !cobrado) return undefined;
    return { previsiones, suscripciones, tarjetas, deudas, sueldoDiario, feriados: FERIADOS, sueldoCobradoPorDia: cobrado };
  }, [previsiones, suscripciones, tarjetas, deudas, sueldoDiario, cobrado]);

  return { datos, cuentas };
}
