"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import type { Moneda, Prevision, RepeticionPrevision, TipoPrevision } from "@/lib/db";
import type { DatosPrevision } from "@/lib/previsionesActions";
import { TIPOS_PREVISION } from "@/lib/previsiones";
import { cn } from "@/lib/utils";
import { inputCls, btnCls, Field } from "@/components/ui";

/** Color de cada tipo, compartido por el calendario, las listas y el formulario. */
export const COLOR_TIPO: Record<TipoPrevision, { texto: string; punto: string; activo: string }> = {
  gasto: { texto: "text-red-400", punto: "bg-red-400", activo: "border-red-400/60 bg-red-500/15 text-red-300" },
  ahorro: { texto: "text-sky-400", punto: "bg-sky-400", activo: "border-sky-400/60 bg-sky-500/15 text-sky-300" },
  ingreso: { texto: "text-emerald-400", punto: "bg-emerald-400", activo: "border-emerald-400/60 bg-emerald-500/15 text-emerald-300" },
  nota: { texto: "text-violet-400", punto: "bg-violet-400", activo: "border-violet-400/60 bg-violet-500/15 text-violet-300" },
};

const PLACEHOLDER_TITULO: Record<TipoPrevision, string> = {
  gasto: "Seguro del auto, cumpleaños…",
  ahorro: "Para la moto, fondo de emergencia…",
  ingreso: "Aguinaldo, un cobro que espero…",
  nota: "Algo que espero que pase…",
};

/**
 * Formulario de una previsión: sirve para crear (desde el día elegido) y para
 * editar (dentro del modal). Si recibe `onEliminar`, muestra el botón.
 */
export default function PrevisionForm({
  fechaInicial,
  prevision,
  etiquetaBoton,
  onGuardar,
  onEliminar,
}: {
  fechaInicial: string;
  prevision?: Prevision;
  etiquetaBoton: string;
  onGuardar: (datos: DatosPrevision) => Promise<void>;
  onEliminar?: () => Promise<void>;
}) {
  const [tipo, setTipo] = useState<TipoPrevision>(prevision?.tipo ?? "gasto");
  const [titulo, setTitulo] = useState(prevision?.titulo ?? "");
  const [monto, setMonto] = useState(prevision && prevision.monto > 0 ? String(prevision.monto) : "");
  const [moneda, setMoneda] = useState<Moneda>(prevision?.moneda ?? "ARS");
  const [fecha, setFecha] = useState(prevision?.fecha ?? fechaInicial);
  const [repetir, setRepetir] = useState<RepeticionPrevision>(prevision?.repetir ?? "ninguna");
  const [nota, setNota] = useState(prevision?.nota ?? "");
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  const esNota = tipo === "nota";

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setMsg(null);
    try {
      await onGuardar({
        tipo,
        titulo,
        fecha,
        monto: esNota ? 0 : Number(monto.replace(",", ".")),
        moneda,
        repetir,
        nota,
      });
      if (!prevision) {
        setTitulo("");
        setMonto("");
        setNota("");
        setRepetir("ninguna");
        setMsg({ ok: true, texto: "Agregada ✓" });
      }
    } catch (err) {
      setMsg({ ok: false, texto: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form onSubmit={enviar} className="grid grid-cols-2 gap-3">
      <div className="col-span-2 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Tipo de previsión">
        {TIPOS_PREVISION.map((t) => (
          <button
            key={t.tipo}
            type="button"
            role="radio"
            aria-checked={tipo === t.tipo}
            onClick={() => setTipo(t.tipo)}
            className={cn(
              "min-h-11 rounded-lg border px-2 text-sm font-medium transition-colors",
              tipo === t.tipo
                ? COLOR_TIPO[t.tipo].activo
                : "border-line text-muted hover:border-line-strong hover:text-zinc-200",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="col-span-2">
        <Field label="Qué esperás">
          <input
            className={inputCls}
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder={PLACEHOLDER_TITULO[tipo]}
          />
        </Field>
      </div>

      {!esNota && (
        <>
          <Field label="Monto previsto">
            <input
              className={inputCls}
              inputMode="decimal"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              placeholder="0"
            />
          </Field>
          <Field label="Moneda">
            <select className={inputCls} value={moneda} onChange={(e) => setMoneda(e.target.value as Moneda)}>
              <option value="ARS">Pesos (ARS)</option>
              <option value="USD">Dólares (USD)</option>
            </select>
          </Field>
        </>
      )}

      <Field label="Fecha">
        <input type="date" className={inputCls} value={fecha} onChange={(e) => setFecha(e.target.value)} />
      </Field>
      <Field label="Se repite">
        <select
          className={inputCls}
          value={repetir}
          onChange={(e) => setRepetir(e.target.value as RepeticionPrevision)}
        >
          <option value="ninguna">No</option>
          <option value="mensual">Cada mes</option>
          <option value="anual">Cada año</option>
        </select>
      </Field>

      <div className="col-span-2">
        <Field label="Detalle (opcional)">
          <input
            className={inputCls}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Cualquier aclaración"
          />
        </Field>
      </div>

      <div className="col-span-2 mt-1 flex items-center justify-between gap-2">
        {onEliminar ? (
          <button
            type="button"
            onClick={onEliminar}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm text-red-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
          >
            <Trash2 size={15} />
            Eliminar
          </button>
        ) : (
          <span />
        )}
        <button type="submit" disabled={guardando} className={btnCls}>
          {guardando ? "Guardando…" : etiquetaBoton}
        </button>
      </div>
      {msg && (
        <p className={cn("col-span-2 text-xs", msg.ok ? "text-emerald-400" : "text-red-400")} role="status">
          {msg.texto}
        </p>
      )}
    </form>
  );
}
