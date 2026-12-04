"use client";

import { Banknote } from "lucide-react";
import type { ResumenSueldos } from "@/lib/previsiones";
import { cn, formatMonedaCompact } from "@/lib/utils";
import { inputCls } from "@/components/ui";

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
  resumen,
  saldoEstimado,
  etiquetaMes,
}: {
  activo: boolean;
  onAlternar: () => void;
  /** Texto del campo; vacío = usar el monto configurado. */
  monto: string;
  onMonto: (valor: string) => void;
  /** Sueldo guardado en Configuración (0 si no hay). */
  montoConfigurado: number;
  resumen?: ResumenSueldos;
  /** Saldo en pesos a fin del mes que se ve, con todo lo previsto (undefined en meses pasados). */
  saldoEstimado?: number;
  etiquetaMes: string;
}) {
  const valorCampo = monto !== "" ? monto : montoConfigurado > 0 ? String(montoConfigurado) : "";

  return (
    <div
      className={cn(
        "mb-3 flex flex-col gap-3 rounded-xl border p-3 transition-colors sm:flex-row sm:items-center",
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
          <p className="text-xs text-subtle">Tocá los días que cobrás. Tocá de nuevo para quitarlo.</p>
        </div>
      ) : (
        <p className="text-xs text-subtle">
          Marcá los días de cobro y mirá cómo cambia tu saldo estimado.
        </p>
      )}

      {/* Reserva siempre dos líneas: si crece al marcar el primer día, la grilla se corre bajo el dedo. */}
      <div className="min-h-9 text-xs text-muted sm:ml-auto sm:min-h-0 sm:text-right" role="status">
        {resumen && resumen.cantidad > 0 ? (
          <>
            <p>
              <span className="font-medium text-emerald-300">
                {resumen.cantidad} {resumen.cantidad === 1 ? "cobro" : "cobros"}
              </span>{" "}
              en {etiquetaMes} ·{" "}
              <span className="tabular-nums">{formatMonedaCompact(resumen.total, "ARS")}</span>
            </p>
            {saldoEstimado != null && (
              <p>
                Saldo estimado a fin de mes:{" "}
                <span className="font-medium tabular-nums text-zinc-100">
                  {formatMonedaCompact(saldoEstimado, "ARS")}
                </span>
              </p>
            )}
          </>
        ) : (
          <p>Todavía no marcaste cobros en {etiquetaMes}.</p>
        )}
      </div>
    </div>
  );
}
