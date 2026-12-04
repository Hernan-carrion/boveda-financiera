"use client";

import { Repeat } from "lucide-react";
import type { Ocurrencia } from "@/lib/previsiones";
import { ETIQUETA_TIPO } from "@/lib/previsiones";
import { cn, formatMonedaCompact } from "@/lib/utils";
import { COLOR_TIPO } from "@/components/PrevisionForm";

/** "10 dic" a partir de "yyyy-MM-dd", sin pasar por Date (evita corrimientos de zona horaria). */
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const diaCorto = (fecha: string) => {
  const [, m, d] = fecha.split("-").map(Number);
  return `${d} ${MESES_CORTOS[m - 1]}`;
};

/**
 * Una previsión en una lista. Las manuales se abren para editar; las que
 * vienen de una suscripción son sólo informativas. Las que no se repiten se
 * pueden tildar como cumplidas.
 */
export default function FilaOcurrencia({
  o,
  mostrarFecha = false,
  onAbrir,
  onCumplida,
}: {
  o: Ocurrencia;
  mostrarFecha?: boolean;
  onAbrir: (o: Ocurrencia) => void;
  onCumplida: (o: Ocurrencia, cumplida: boolean) => void;
}) {
  const manual = o.origen === "manual";
  const sePuedeTildar = manual && !o.repite && o.tipo !== "nota";
  const color = COLOR_TIPO[o.tipo];

  return (
    <li className="flex items-center gap-3 bg-surface px-3 py-2.5">
      {sePuedeTildar ? (
        <input
          type="checkbox"
          checked={o.cumplida}
          onChange={(e) => onCumplida(o, e.target.checked)}
          aria-label={`Marcar "${o.titulo}" como cumplida`}
          className="size-5 shrink-0"
        />
      ) : (
        <span className={cn("ml-1.5 size-2 shrink-0 rounded-full", color.punto)} aria-hidden />
      )}

      <button
        type="button"
        onClick={() => onAbrir(o)}
        disabled={!manual}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3 rounded-md text-left",
          manual && "hover:bg-zinc-800/40",
          o.cumplida && "opacity-50",
        )}
      >
        {mostrarFecha && <span className="w-12 shrink-0 text-xs tabular-nums text-subtle">{diaCorto(o.fecha)}</span>}
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm text-zinc-200", o.cumplida && "line-through")}>{o.titulo}</span>
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-subtle">
            <span className={color.texto}>{ETIQUETA_TIPO[o.tipo]}</span>
            {o.origen === "suscripcion" && <span>Suscripción{o.cumplida ? " · ya cobrada" : ""}</span>}
            {o.origen === "tarjeta" && <span>Tarjeta{o.cumplida ? " · pagado" : " · vence"}</span>}
            {o.origen === "sueldo_diario" && <span>Sueldo diario · automático{o.cumplida ? " · ya pasó" : ""}</span>}
            {manual && o.repite && (
              <span className="inline-flex items-center gap-1">
                <Repeat size={11} aria-hidden />
                {o.prevision?.repetir === "anual" ? "Cada año" : "Cada mes"}
              </span>
            )}
            {o.nota && <span className="truncate">{o.nota}</span>}
          </span>
        </span>
        {o.tipo !== "nota" && (
          <span className={cn("shrink-0 text-sm font-semibold tabular-nums", color.texto)}>
            {o.tipo === "ingreso" ? "+" : ""}
            {formatMonedaCompact(o.monto, o.moneda)}
          </span>
        )}
      </button>
    </li>
  );
}
