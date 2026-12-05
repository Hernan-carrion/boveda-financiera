"use client";

import { Banknote } from "lucide-react";
import type { ResumenSueldos } from "@/lib/previsiones";
import { cn, formatMonedaCompact } from "@/lib/utils";
import { inputCls } from "@/components/ui";
import Interruptor from "@/components/Interruptor";
import SaldoSueldo from "@/components/SaldoSueldo";

/**
 * Barra sobre el calendario para marcar a mano los días de cobro de sueldo.
 * Con el modo prendido, tocar un día lo marca (o lo desmarca) con el monto de
 * acá; el resto del calendario no cambia.
 */
export default function BarraSueldoCalendario({
  activo,
  onAlternar,
  monto,
  onMonto,
  montoConfigurado,
  domingos,
  onDomingos,
  resumen,
  saldoEstimado,
  saldoSueldo,
  etiquetaMes,
}: {
  activo: boolean;
  onAlternar: () => void;
  /** Texto del campo; vacío = usar el monto configurado. */
  monto: string;
  onMonto: (valor: string) => void;
  /** Monto por defecto de cada cobro: lo que se cobra por día (0 si no hay). */
  montoConfigurado: number;
  /** Si los domingos también suman sueldo automático. */
  domingos: boolean;
  onDomingos: (incluir: boolean) => void;
  resumen?: ResumenSueldos;
  /** Saldo en pesos a fin del mes que se ve, con todo lo previsto (undefined en meses pasados). */
  saldoEstimado?: number;
  /** Saldo del sueldo contando hoy (+ a favor, − en contra); undefined si no se lleva la cuenta. */
  saldoSueldo?: number;
  etiquetaMes: string;
}) {
  const valorCampo = monto !== "" ? monto : montoConfigurado > 0 ? String(montoConfigurado) : "";

  return (
    <div
      className={cn(
        "mb-3 flex flex-col gap-3 rounded-xl border p-3 transition-colors sm:flex-row sm:flex-wrap sm:items-center",
        activo ? "border-emerald-400/50 bg-emerald-500/10" : "border-line bg-surface",
      )}
    >
      <button
        type="button"
        onClick={onAlternar}
        aria-pressed={activo}
        className={cn(
          "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors",
          activo
            ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
            : "border-line text-zinc-200 hover:border-line-strong hover:bg-zinc-800/60",
        )}
      >
        <Banknote size={16} aria-hidden />
        {activo ? "Listo" : "Marcar cobros de sueldo"}
      </button>

      {activo ? (
        <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-2">
          <label className="flex items-center gap-2 text-xs text-muted">
            Monto de cada cobro
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              className={`${inputCls} w-36`}
              value={valorCampo}
              onChange={(e) => onMonto(e.target.value)}
              placeholder="Monto"
              aria-label="Monto de cada cobro de sueldo"
            />
          </label>
          <p className="text-xs text-subtle">
            Tocá un día para fijar su monto (por ejemplo, medio turno). Tocá de nuevo para volver al automático.
          </p>
        </div>
      ) : (
        <p className="text-xs text-subtle">
          Cada día suma tu sueldo solo. Elegí un día para apagarlo (feriado, día libre) o ajustar su monto.
        </p>
      )}

      {/* Reserva siempre dos líneas: si crece al marcar el primer día, la grilla se corre bajo el dedo. */}
      <div className="min-h-9 text-xs text-muted sm:ml-auto sm:min-h-0 sm:text-right" role="status">
        <p>
          {resumen && resumen.cantidad > 0 ? (
            <>
              <span className="font-medium text-emerald-300">
                {resumen.cantidad} {resumen.cantidad === 1 ? "día ajustado" : "días ajustados"}
              </span>{" "}
              en {etiquetaMes} ·{" "}
              <span className="tabular-nums">{formatMonedaCompact(resumen.total, "ARS")}</span>
            </>
          ) : montoConfigurado > 0 ? (
            <>
              Sueldo automático:{" "}
              <span className="font-medium text-emerald-300 tabular-nums">
                {formatMonedaCompact(montoConfigurado, "ARS")}
              </span>{" "}
              por día, {domingos ? "todos los días" : "lunes a sábado"}
            </>
          ) : (
            <>Sin sueldo por día configurado.</>
          )}
        </p>
        {saldoSueldo != null && <SaldoSueldo saldo={saldoSueldo} />}
        {saldoEstimado != null && (
          <p>
            Saldo estimado a fin de mes:{" "}
            <span className="font-medium tabular-nums text-zinc-100">
              {formatMonedaCompact(saldoEstimado, "ARS")}
            </span>
          </p>
        )}
      </div>

      <Interruptor
        activo={domingos}
        onCambiar={onDomingos}
        titulo="Cobro los domingos"
        detalle="Apagalo si no trabajás los domingos."
        className="sm:basis-full"
      />
    </div>
  );
}
