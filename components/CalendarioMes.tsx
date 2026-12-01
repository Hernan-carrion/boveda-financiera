"use client";

import type { TipoPrevision } from "@/lib/db";
import type { MonthKey } from "@/lib/historical";
import { diasDelMes } from "@/lib/sueldo";
import type { Ocurrencia } from "@/lib/previsiones";
import { cn } from "@/lib/utils";
import { COLOR_TIPO } from "@/components/PrevisionForm";

const NOMBRES_DIA = ["L", "M", "M", "J", "V", "S", "D"];
const ORDEN_PUNTOS: TipoPrevision[] = ["ingreso", "gasto", "ahorro", "nota"];

/** Grilla del mes (lunes a domingo): un punto de color por cada tipo que cae ese día. */
export default function CalendarioMes({
  mes,
  porDia,
  seleccionado,
  hoy,
  onSeleccionar,
}: {
  mes: MonthKey;
  porDia: Map<string, Ocurrencia[]>;
  seleccionado: string;
  hoy: string;
  onSeleccionar: (fecha: string) => void;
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
        const tipos = ORDEN_PUNTOS.filter((t) => delDia.some((o) => o.tipo === t));
        const activo = c.fecha === seleccionado;
        return (
          <button
            key={c.fecha}
            type="button"
            onClick={() => onSeleccionar(c.fecha)}
            aria-pressed={activo}
            aria-label={`${c.numero}${delDia.length ? `, ${delDia.length} previsiones` : ""}`}
            className={cn(
              "flex min-h-14 flex-col items-center justify-start gap-1 rounded-lg border pt-1.5 text-sm font-medium tabular-nums transition-colors sm:min-h-16",
              activo
                ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-100"
                : "border-line bg-surface text-zinc-300 hover:bg-zinc-800/60",
              c.fecha === hoy && !activo && "border-zinc-400/70 text-zinc-50",
            )}
          >
            {c.numero}
            <span className="flex h-1.5 items-center gap-0.5" aria-hidden>
              {tipos.map((t) => (
                <span key={t} className={cn("size-1.5 rounded-full", COLOR_TIPO[t].punto)} />
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}
