"use client";

import { useEffect, useRef } from "react";
import { Check, X } from "lucide-react";
import type { Habito } from "@/lib/db";
import { contarEstados, type DiaCalendarioHabito, type EstadoCelda } from "@/lib/habitos";
import { cn } from "@/lib/utils";

const LETRA_DIA = ["D", "L", "M", "M", "J", "V", "S"];

const CLASE_ESTADO: Record<EstadoCelda, string> = {
  completa: "",
  incompleta: "border-red-500/50 bg-red-500/15 text-red-400 hover:bg-red-500/25",
  pendiente: "border-zinc-400/60 bg-transparent text-subtle hover:bg-white/10",
  previa: "border-line bg-zinc-900/40 text-subtle hover:bg-zinc-800/60",
  futura: "cursor-not-allowed border-line/50 bg-transparent opacity-35",
};

const TEXTO_ESTADO: Record<EstadoCelda, string> = {
  completa: "completo",
  incompleta: "incompleto",
  pendiente: "pendiente",
  previa: "sin marcar",
  futura: "todavía no llegó",
};

/**
 * Tracker del mes: una fila por hábito y una celda por día. Un click marca el
 * día como completo y otro lo desmarca. Los días pasados sin marcar (y hoy,
 * desde las 23:58) se muestran en rojo como incompletos. En el celular se
 * desplaza en horizontal con la columna de nombres fija.
 */
export default function TrackerHabitos({
  habitos,
  celdas,
  hoy,
  estadoDe,
  onTocar,
}: {
  habitos: Habito[];
  celdas: DiaCalendarioHabito[];
  /** "yyyy-MM-dd" de hoy. */
  hoy: string;
  estadoDe: (habitoId: number, fecha: string) => EstadoCelda;
  onTocar: (habitoId: number, fecha: string) => void;
}) {
  const contenedor = useRef<HTMLDivElement>(null);
  const columnaHoy = useRef<HTMLTableCellElement>(null);
  const hoyEnEsteMes = celdas.some((c) => c.fecha === hoy);
  const primerDia = celdas[0]?.fecha;

  // Al abrir (o cambiar de mes) deja el día de hoy a la vista. Espera a que el
  // contenedor tenga ancho real (en el primer render puede medir 0) y descuenta
  // la columna de nombres, que queda fija encima del scroll.
  useEffect(() => {
    const cont = contenedor.current;
    if (!cont) return;
    let hecho = false;

    const centrar = () => {
      if (hecho || cont.clientWidth === 0) return;
      hecho = true;
      const col = columnaHoy.current;
      if (!col) {
        cont.scrollLeft = 0;
        return;
      }
      const fija = cont.querySelector("thead th")?.getBoundingClientRect().width ?? 0;
      const izq = col.getBoundingClientRect().left - cont.getBoundingClientRect().left;
      // Posición de la columna dentro del contenido, sin importar el scroll actual.
      const izqContenido = izq + cont.scrollLeft;
      if (izqContenido + col.clientWidth <= cont.clientWidth) {
        // Ya se ve sin desplazar (principios de mes): no mover, así no queda
        // la primera celda cortada debajo de la columna de nombres.
        cont.scrollLeft = 0;
        return;
      }
      const centro = izq - fija - (cont.clientWidth - fija) / 2 + col.clientWidth / 2;
      cont.scrollLeft = Math.max(0, cont.scrollLeft + centro);
    };

    centrar();
    const observador = new ResizeObserver(centrar);
    observador.observe(cont);
    return () => observador.disconnect();
  }, [primerDia, hoyEnEsteMes]);

  return (
    <div>
      <div
        ref={contenedor}
        className="overflow-x-auto rounded-2xl border border-line bg-surface"
        tabIndex={0}
        aria-label="Tracker de hábitos del mes"
      >
        <table className="border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 w-28 min-w-28 max-w-28 border-b border-line bg-surface-strong px-3 py-2 text-left font-medium text-muted sm:w-auto sm:min-w-44 sm:max-w-none"
              >
                Hábito
              </th>
              {celdas.map((c) => {
                const esHoy = c.fecha === hoy;
                return (
                  <th
                    key={c.fecha}
                    ref={esHoy ? columnaHoy : undefined}
                    scope="col"
                    aria-current={esHoy ? "date" : undefined}
                    className={cn(
                      "border-b border-line px-0.5 py-1.5 text-center font-normal",
                      esHoy ? "bg-white/[0.04] text-zinc-50" : "text-subtle",
                    )}
                  >
                    <span className="block text-[0.65rem] uppercase leading-none">
                      {LETRA_DIA[c.diaSemana]}
                    </span>
                    <span
                      className={cn(
                        "mt-1 block font-tech text-xs tabular-nums",
                        esHoy && "font-semibold text-emerald-300",
                      )}
                    >
                      {c.numero}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {habitos.map((h) => {
              if (h.id == null) return null;
              const id = h.id;
              const estados = celdas.map((c) => estadoDe(id, c.fecha));
              const { completas, incompletas } = contarEstados(estados);
              return (
                <tr key={id}>
                  <th
                    scope="row"
                    className="sticky left-0 z-10 w-28 min-w-28 max-w-28 border-b border-line/60 bg-surface-strong px-3 py-1.5 text-left font-normal sm:w-auto sm:min-w-44 sm:max-w-none"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ background: h.color_hex }}
                        aria-hidden
                      />
                      <span className="min-w-0 truncate text-sm text-zinc-200">{h.nombre}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 pl-[1.125rem] text-[0.7rem] text-subtle">
                      <span className="font-tech tabular-nums">
                        {completas}
                        <span className="text-subtle/70">/{completas + incompletas}</span>
                      </span>
                    </div>
                  </th>
                  {celdas.map((c, i) => {
                    const estado = estados[i];
                    return (
                      <td
                        key={c.fecha}
                        className={cn(
                          "border-b border-line/60 p-0.5 text-center",
                          c.fecha === hoy && "bg-white/[0.04]",
                        )}
                      >
                        <button
                          type="button"
                          disabled={estado === "futura"}
                          onClick={() => onTocar(id, c.fecha)}
                          aria-pressed={estado === "completa"}
                          aria-label={`${h.nombre}, día ${c.numero}: ${TEXTO_ESTADO[estado]}`}
                          className={cn(
                            "grid size-11 place-items-center rounded-md border border-transparent transition-colors duration-150 sm:size-9 lg:size-8",
                            CLASE_ESTADO[estado],
                          )}
                          style={
                            estado === "completa"
                              ? { background: h.color_hex, borderColor: h.color_hex }
                              : undefined
                          }
                        >
                          {estado === "completa" && (
                            <Check size={15} strokeWidth={3} className="text-zinc-950" aria-hidden />
                          )}
                          {estado === "incompleta" && <X size={15} strokeWidth={3} aria-hidden />}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-subtle">
        <li className="flex items-center gap-1.5">
          <span className="grid size-4 place-items-center rounded bg-emerald-400">
            <Check size={11} strokeWidth={3} className="text-zinc-950" aria-hidden />
          </span>
          Completo
        </li>
        <li className="flex items-center gap-1.5">
          <span className="grid size-4 place-items-center rounded border border-red-500/50 bg-red-500/15 text-red-400">
            <X size={11} strokeWidth={3} aria-hidden />
          </span>
          Incompleto
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-4 rounded border border-zinc-400/60" aria-hidden />
          Pendiente de hoy
        </li>
        <li>Si a las 23:58 no marcaste nada, el día queda en rojo.</li>
      </ul>
    </div>
  );
}
