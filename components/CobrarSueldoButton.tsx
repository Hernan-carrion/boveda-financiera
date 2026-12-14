"use client";

import { useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { Banknote } from "lucide-react";
import { toast } from "sonner";
import { getMontoSueldo } from "@/lib/config";
import { cobrarSueldo, type DestinoSueldo } from "@/lib/actions";
import { bovedaDB } from "@/lib/db";
import { FERIADOS } from "@/lib/feriados";
import { sueldoDeHoy, type SueldoDeHoy } from "@/lib/previsiones";
import { getSueldoDiarioConfig, inicioCobrosSueldo } from "@/lib/sueldoDiario";
import { formatMoneda } from "@/lib/utils";
import { Card, inputCls, btnCls, btnGhostCls } from "@/components/ui";
import SaldoSueldo from "@/components/SaldoSueldo";

/** Sueldo de hoy según el calendario (lo previsto, lo cobrado y lo que falta). */
function useSueldoDeHoy(): (SueldoDeHoy & { conArrastre: boolean }) | undefined {
  return useLiveQuery(async () => {
    const hoy = new Date();
    const [previsiones, sueldoDiario] = await Promise.all([bovedaDB.previsiones.toArray(), getSueldoDiarioConfig()]);
    // Con arrastre hace falta todo lo cobrado desde que empezó; si no, sólo lo de hoy.
    const desde = inicioCobrosSueldo(sueldoDiario, hoy);
    const transacciones = await bovedaDB.transacciones.filter((t) => t.fecha >= desde).toArray();
    return {
      ...sueldoDeHoy(
        { previsiones, suscripciones: [], tarjetas: [], deudas: [], sueldoDiario, feriados: FERIADOS },
        transacciones,
        hoy,
      ),
      conArrastre: !!sueldoDiario.arrastreDesde,
    };
  }, []);
}

/** Lo que dice el calendario del sueldo de hoy, en una línea. */
function estadoDelDia(h: SueldoDeHoy | undefined): string | null {
  if (!h) return null;
  if (h.arrastre !== 0 && h.previsto === 0) {
    const dif = formatMoneda(Math.abs(h.arrastre), "ARS");
    return h.arrastre > 0
      ? `Hoy no es día de cobro: tenés ${dif} a favor para el próximo día de trabajo.`
      : `Hoy no es día de cobro. Los ${dif} cobrados de más se descuentan el próximo día de trabajo.`;
  }
  if (h.arrastre !== 0) {
    const dif = formatMoneda(Math.abs(h.arrastre), "ARS");
    const prefijo =
      h.arrastre < 0
        ? `Cobraste ${dif} de más en días anteriores: se descuenta hoy.`
        : `Te quedaron debiendo ${dif} de días anteriores: se suman hoy.`;
    const resto =
      h.falta > 0
        ? `Hoy te corresponden ${formatMoneda(h.falta, "ARS")}${h.cobrado > 0 ? " más" : ""}.`
        : "Hoy no te corresponde cobrar más.";
    return `${prefijo} ${resto}`;
  }
  if (h.cobrado > 0) {
    return h.falta > 0
      ? `Hoy cobraste ${formatMoneda(h.cobrado, "ARS")}; el calendario prevé ${formatMoneda(h.falta, "ARS")} más.`
      : `Hoy ya cobraste ${formatMoneda(h.cobrado, "ARS")}: el calendario lo da por cumplido.`;
  }
  if (h.previsto > 0) return `El calendario prevé ${formatMoneda(h.previsto, "ARS")} de sueldo para hoy.`;
  return "El calendario no prevé sueldo para hoy (día libre, feriado o domingo apagado).";
}

const DESTINOS: { valor: DestinoSueldo; nombre: string }[] = [
  { valor: "mercadopago", nombre: "Mercado Pago" },
  { valor: "efectivo", nombre: "Efectivo" },
];

/**
 * Acción rápida del dashboard: acredita un cobro de sueldo en Mercado Pago o en
 * efectivo, a elección. Está atada al calendario: el monto viene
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
  const [destino, setDestino] = useState<DestinoSueldo>("mercadopago");
  const nombreDestino = DESTINOS.find((d) => d.valor === destino)!.nombre;

  // Con arrastre el monto sugerido es lo que falta hoy (puede ser 0 si ya cobraste de más); sin él, el de Configuración.
  const sugerido = hoy?.conArrastre ? hoy.falta : hoy && hoy.falta > 0 ? hoy.falta : montoConfigurado;
  const montoStr =
    montoInput !== "" ? montoInput : sugerido && sugerido > 0 ? String(sugerido) : "";

  // Con la cuenta del sueldo entre días, en un día sin trabajo no se cobra.
  const sinCobroHoy = !!hoy?.conArrastre && hoy.previsto === 0;

  async function cobrar(monto?: number) {
    const m = monto ?? Number(montoStr);
    if (!(m > 0)) {
      toast.error("Ingresá un monto válido.");
      return;
    }
    setCobrando(true);
    try {
      const r = await cobrarSueldo(m, destino);
      toast.success(`Sueldo acreditado a ${nombreDestino}: ${formatMoneda(r.monto, r.moneda)}`);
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
        <span className="text-sm font-medium">Cobrar sueldo</span>
      </div>
      <div role="radiogroup" aria-label="Dónde cobrar el sueldo" className="flex gap-2">
        {DESTINOS.map((d) => (
          <button
            key={d.valor}
            type="button"
            role="radio"
            aria-checked={destino === d.valor}
            onClick={() => setDestino(d.valor)}
            className={destino === d.valor ? btnCls : btnGhostCls}
          >
            {d.nombre}
          </button>
        ))}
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
        onClick={() => cobrar()}
        disabled={cobrando || sinCobroHoy || !(Number(montoStr) > 0)}
        className={btnCls}
      >
        {cobrando ? "Acreditando…" : "Cobrar"}
      </button>
      {hoy && hoy.montoTurno && hoy.turnos && hoy.falta > 0 && (hoy.turnosCobrados ?? 0) < hoy.turnos ? (
        <button
          type="button"
          onClick={() => cobrar(Math.min(hoy.falta, hoy.montoTurno as number))}
          disabled={cobrando}
          className={btnGhostCls}
        >
          Cobrar turno {(hoy.turnosCobrados ?? 0) + 1} de {hoy.turnos} ({formatMoneda(Math.min(hoy.falta, hoy.montoTurno), "ARS")})
        </button>
      ) : null}
      {hoy && hoy.montoTurno && hoy.turnos ? (
        <p className="basis-full text-xs text-subtle">
          Hoy: {hoy.turnos} {hoy.turnos === 1 ? "turno" : "turnos"} de {formatMoneda(hoy.montoTurno, "ARS")} · cobrados{" "}
          {hoy.turnosCobrados ?? 0} de {hoy.turnos}
        </p>
      ) : null}
      {sinCobroHoy && (
        <p className="basis-full text-xs text-amber-300">
          Si hoy trabajaste igual, marcá el día en{" "}
          <Link href="/sueldo" className="underline underline-offset-4">
            Cuenta sueldo
          </Link>{" "}
          y vas a poder cobrar.
        </p>
      )}
      {hoy?.conArrastre && <SaldoSueldo saldo={hoy.saldo} className="basis-full text-xs text-subtle" />}
      <span className="basis-full text-xs text-subtle">
        {estadoDelDia(hoy) ?? `a ${nombreDestino} · podés cambiar el monto antes de cobrar`}{" "}
        <Link href="/calendario" className="text-emerald-400 hover:underline">
          Ver el calendario
        </Link>
      </span>
    </Card>
  );
}
