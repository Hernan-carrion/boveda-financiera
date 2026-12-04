"use client";

import { Banknote } from "lucide-react";
import type { TipoPrevision } from "@/lib/db";
import type { MonthKey } from "@/lib/historical";
import { diasDelMes } from "@/lib/sueldo";
import { esOcurrenciaSueldo, type Ocurrencia, type SaldoDia } from "@/lib/previsiones";
import { abreviarMonto, cn, formatMonedaCompact } from "@/lib/utils";
import { COLOR_TIPO } from "@/components/PrevisionForm";

const NOMBRES_DIA = ["L", "M", "M", "J", "V", "S", "D"];
const ORDEN_PUNTOS: TipoPrevision[] = ["ingreso", "gasto", "ahorro", "nota"];

/**
 * Grilla del mes (lunes a domingo): un punto de color por cada tipo que cae ese
 * día y, debajo, el saldo de ese día: real hasta ayer, estimado desde hoy.
 */
export default function CalendarioMes({
  mes,
  porDia,
  seleccionado,
  hoy,
  onSeleccionar,
  sueldos,
  modoSueldo = false,
  saldos,
}: {
  mes: MonthKey;
  porDia: Map<string, Ocurrencia[]>;
  seleccionado: string;
  hoy: string;
  onSeleccionar: (fecha: string) => void;
  /** Días con un cobro de sueldo marcado: se pintan aparte del resto. */
  sueldos?: Map<string, Ocurrencia>;
  /** Con el modo sueldo prendido, tocar un día lo marca o desmarca como cobro. */
  modoSueldo?: boolean;
  /** Saldo en pesos de cada día ("yyyy-MM-dd"): real si el día ya cerró, estimado desde hoy. */
  saldos?: Map<string, SaldoDia>;
}) {
  const celdas = diasDelMes(mes);
  // diaSemana: 0 = domingo; en la grilla el lunes va primero.
  const relleno = celdas.length > 0 ? (celdas[0].diaSemana + 6) % 7 : 0;

  return (
    <div className="grid grid-cols-7 gap-1 text-center text-xs text-subtle sm:gap-1.5">
      {NOMBRES_DIA.map((n, i) => (
        <div key={i} className="pb-1" aria-hidden>
          {n}
        </div>
      ))}
      {Array.from({ length: relleno }).map((_, i) => (
        <div key={`relleno-${i}`} />
      ))}
      {celdas.map((c) => {
        const delDia = porDia.get(c.fecha) ?? [];
        // El sueldo se dibuja con su propio ícono: no repite el punto verde de "ingreso".
        const tipos = ORDEN_PUNTOS.filter((t) =>
          delDia.some((o) => o.tipo === t && !esOcurrenciaSueldo(o)),
        );
        const activo = c.fecha === seleccionado;
        const sueldo = sueldos?.get(c.fecha);
        const saldo = saldos?.get(c.fecha);
        // En modo sueldo el aria-pressed refleja si ese día tiene cobro marcado.
        const presionado = modoSueldo ? !!sueldo : activo;
        // El sueldo se anuncia aparte, no como una "previsión" más.
        const otras = delDia.filter((o) => !esOcurrenciaSueldo(o)).length;
        const etiqueta = [
          `${c.numero}`,
          otras ? `${otras} ${otras === 1 ? "previsión" : "previsiones"}` : "",
          sueldo ? (sueldo.cumplida ? "sueldo cobrado" : "sueldo previsto") : "",
          saldo ? `saldo ${saldo.real ? "real" : "estimado"} ${formatMonedaCompact(saldo.saldo, "ARS")}` : "",
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <button
            key={c.fecha}
            type="button"
            onClick={() => onSeleccionar(c.fecha)}
            aria-pressed={presionado}
            aria-label={modoSueldo ? `Marcar sueldo el ${etiqueta}` : etiqueta}
            className={cn(
              "flex min-h-[4.5rem] flex-col items-center justify-start gap-0.5 rounded-lg border px-0.5 pt-1.5 text-sm font-medium tabular-nums transition-colors sm:min-h-20",
              activo
                ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-100"
                : "border-line bg-surface text-zinc-300 hover:bg-zinc-800/60",
              sueldo && !activo && "border-emerald-400/50 bg-emerald-500/10 text-emerald-200",
              c.fecha === hoy && !activo && !sueldo && "border-zinc-400/70 text-zinc-50",
              modoSueldo && !sueldo && "border-dashed",
            )}
          >
            {c.numero}
            <span className="flex h-3 items-center gap-0.5" aria-hidden>
              {sueldo && (
                <Banknote size={13} className={sueldo.cumplida ? "text-emerald-200" : "text-emerald-400"} />
              )}
              {tipos.map((t) => (
                <span key={t} className={cn("size-1.5 rounded-full", COLOR_TIPO[t].punto)} />
              ))}
            </span>
            <span
              aria-hidden
              className={cn(
                "max-w-full truncate text-[10px] font-normal leading-none",
                saldo == null ? "invisible" : saldo.saldo < 0 ? "text-rose-400" : saldo.real ? "text-zinc-200" : "text-subtle italic",
              )}
            >
              {saldo == null ? "·" : abreviarMonto(saldo.saldo)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
