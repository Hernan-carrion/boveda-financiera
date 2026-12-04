"use client";

import { useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { Banknote } from "lucide-react";
import { toast } from "sonner";
import { getMontoSueldo } from "@/lib/config";
import { cobrarSueldo } from "@/lib/actions";
import { bovedaDB } from "@/lib/db";
import { FERIADOS } from "@/lib/feriados";
import { sueldoDeHoy, type SueldoDeHoy } from "@/lib/previsiones";
import { getSueldoDiarioConfig } from "@/lib/sueldoDiario";
import { formatMoneda } from "@/lib/utils";
import { Card, inputCls, btnCls } from "@/components/ui";

/** Sueldo de hoy según el calendario (lo previsto, lo cobrado y lo que falta). */
function useSueldoDeHoy(): SueldoDeHoy | undefined {
  return useLiveQuery(async () => {
    const hoy = new Date();
    const inicioDelDia = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()).toISOString();
    const [previsiones, sueldoDiario, transacciones] = await Promise.all([
      bovedaDB.previsiones.toArray(),
      getSueldoDiarioConfig(),
      bovedaDB.transacciones.filter((t) => t.fecha >= inicioDelDia).toArray(),
    ]);
    return sueldoDeHoy(
      { previsiones, suscripciones: [], tarjetas: [], deudas: [], sueldoDiario, feriados: FERIADOS },
      transacciones,
      hoy,
    );
  }, []);
}

/** Lo que dice el calendario del sueldo de hoy, en una línea. */
function estadoDelDia(h: SueldoDeHoy | undefined): string | null {
  if (!h) return null;
  if (h.cobrado > 0) {
    return h.falta > 0
      ? `Hoy cobraste ${formatMoneda(h.cobrado, "ARS")}; el calendario prevé ${formatMoneda(h.falta, "ARS")} más.`
      : `Hoy ya cobraste ${formatMoneda(h.cobrado, "ARS")}: el calendario lo da por cumplido.`;
  }
  if (h.previsto > 0) return `El calendario prevé ${formatMoneda(h.previsto, "ARS")} de sueldo para hoy.`;
  return "El calendario no prevé sueldo para hoy (día libre, feriado o domingo apagado).";
}

/**
 * Acción rápida del dashboard: acredita un cobro de sueldo directo a Mercado
 * Pago (siempre esa cuenta). Está atada al calendario: el monto viene
 * precargado con lo que el calendario todavía prevé para hoy (o, si no prevé
 * nada, con el de Configuración) y se puede pisar antes de confirmar. Lo que se
 * cobra acá se descuenta del sueldo previsto de hoy, así el saldo estimado no
 * lo cuenta dos veces.
 */
export default function CobrarSueldoButton() {
  const montoConfigurado = useLiveQuery(() => getMontoSueldo(), []);
  const hoy = useSueldoDeHoy();
  const [montoInput, setMontoInput] = useState("");
  const [cobrando, setCobrando] = useState(false);

  const sugerido = hoy && hoy.falta > 0 ? hoy.falta : montoConfigurado;
  const montoStr =
    montoInput !== "" ? montoInput : sugerido && sugerido > 0 ? String(sugerido) : "";

  async function cobrar() {
    const m = Number(montoStr);
    if (!(m > 0)) {
      toast.error("Ingresá un monto válido.");
      return;
    }
    setCobrando(true);
    try {
      const r = await cobrarSueldo(m);
      toast.success(`Sueldo acreditado a Mercado Pago: ${formatMoneda(r.monto, r.moneda)}`);
      setMontoInput("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo acreditar el sueldo.");
    } finally {
      setCobrando(false);
    }
  }

  return (
    <Card className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2 text-zinc-300">
        <Banknote size={16} className="text-emerald-400" />
        <span className="text-sm font-medium">Cobrar sueldo a Mercado Pago</span>
      </div>
      <input
        type="number"
        min={0}
        step="0.01"
        className={`${inputCls} w-36`}
        value={montoStr}
        onChange={(e) => setMontoInput(e.target.value)}
        placeholder="Monto"
      />
      <button
        type="button"
        onClick={cobrar}
        disabled={cobrando || !(Number(montoStr) > 0)}
        className={btnCls}
      >
        {cobrando ? "Acreditando…" : "Cobrar"}
      </button>
      <span className="basis-full text-xs text-subtle">
        {estadoDelDia(hoy) ?? "a Mercado Pago · podés cambiar el monto antes de cobrar"}{" "}
        <Link href="/calendario" className="text-emerald-400 hover:underline">
          Ver el calendario
        </Link>
      </span>
    </Card>
  );
}
