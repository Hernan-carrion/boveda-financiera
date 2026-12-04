"use client";

import { cn } from "@/lib/utils";

/**
 * Interruptor prendido/apagado accesible (`role="switch"`). El área táctil es
 * toda la fila, no sólo la perilla, para que sea cómodo en el celular.
 */
export default function Interruptor({
  activo,
  onCambiar,
  titulo,
  detalle,
  disabled,
  className,
}: {
  activo: boolean;
  onCambiar: (nuevo: boolean) => void;
  titulo: string;
  detalle?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      disabled={disabled}
      onClick={() => onCambiar(!activo)}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-lg border border-line px-3 py-2 text-left transition-colors",
        "hover:border-line-strong hover:bg-zinc-800/40 disabled:opacity-50",
        className,
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-zinc-200">{titulo}</span>
        {detalle && <span className="block text-xs text-subtle">{detalle}</span>}
      </span>
      <span
        aria-hidden
        className={cn(
          "relative h-6 w-10 shrink-0 rounded-full transition-colors",
          activo ? "bg-emerald-500" : "bg-zinc-700",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all",
            activo ? "left-[1.125rem]" : "left-0.5",
          )}
        />
      </span>
    </button>
  );
}
