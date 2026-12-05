"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import type { Cuenta, Suscripcion } from "@/lib/db";
import { pagarTarjetasDelPeriodo } from "@/lib/pagoTarjetas";
import type { FilaPreviewPago } from "@/lib/reintegroTarjeta";
import { formatMoneda } from "@/lib/utils";
import { Card, EmptyState, btnGhostCls, inlineLinkCls, inputCls } from "@/components/ui";

const PERIODOS_VISIBLES = 3;

/**
 * Pago único de las tarjetas: por período junta los resúmenes de todas las
 * tarjetas, les resta las suscripciones que se descuentan y se paga con UN
 * solo egreso. Las suscripciones siguen activas y se cobran aparte, en su
 * fecha; acá sólo bajan lo que le transferís a quien paga las tarjetas.
 */
export default function PreviewPagoTarjeta({
  descontables,
  filas,
  cuentas,
}: {
  descontables: Suscripcion[];
  filas: FilaPreviewPago[];
  cuentas: Cuenta[];
}) {
  if (descontables.length === 0 && filas.length === 0) {
    return (
      <EmptyState>
        No hay resúmenes pendientes de pago. Marcá en{" "}
        <Link href="/suscripciones" prefetch={false} className={inlineLinkCls}>
          Suscripciones
        </Link>{" "}
        cuáles se descuentan de la tarjeta para ver el total neto.
      </EmptyState>
    );
  }

  const visibles = filas.slice(0, PERIODOS_VISIBLES);
  const resto = filas.slice(PERIODOS_VISIBLES);

  return (
    <Card className="flex flex-col gap-4">
      {descontables.length > 0 && (
      <div>
        <p className="text-xs text-subtle">
          Suscripciones que se descuentan cada mes (siguen activas y se cobran
          aparte, en su fecha):
        </p>
        <ul className="mt-2 flex flex-wrap gap-2">
          {descontables.map((s) => (
            <li
              key={s.id}
              className="rounded-full bg-zinc-800/80 px-2.5 py-1 text-xs text-zinc-300"
            >
              {s.descripcion}{" "}
              <span className="tabular-nums text-zinc-100">
                {formatMoneda(Math.abs(s.monto), s.moneda)}
              </span>
            </li>
          ))}
        </ul>
        <Link
          href="/suscripciones"
          prefetch={false}
          className={`${inlineLinkCls} mt-2 inline-block text-xs`}
        >
          Cambiar cuáles se descuentan
        </Link>
      </div>
      )}

      {filas.length === 0 ? (
        <p className="text-sm text-subtle">No hay resúmenes pendientes de pago.</p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-line">
            {visibles.map((f) => (
              <FilaPeriodo key={`${f.periodo}-${f.moneda}`} fila={f} cuentas={cuentas} />
            ))}
          </ul>
          {resto.length > 0 && (
            <details>
              <summary className="flex min-h-11 items-center text-sm text-zinc-300 hover:text-zinc-100">
                Ver {resto.length} {resto.length === 1 ? "período" : "períodos"} más
              </summary>
              <ul className="flex flex-col divide-y divide-line">
                {resto.map((f) => (
                  <FilaPeriodo key={`${f.periodo}-${f.moneda}`} fila={f} cuentas={cuentas} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </Card>
  );
}

function FilaPeriodo({ fila, cuentas }: { fila: FilaPreviewPago; cuentas: Cuenta[] }) {
  const { periodo, moneda, bruto, descuento, neto, detalle } = fila;
  const [cuentaId, setCuentaId] = useState("");
  const [pagando, setPagando] = useState(false);
  const cuentasMoneda = cuentas.filter((c) => c.moneda === moneda);
  const aFavor = neto <= 0;

  async function pagar(e: React.FormEvent) {
    e.preventDefault();
    const id = Number(cuentaId);
    if (!id) {
      toast.error("Elegí desde qué cuenta pagás.");
      return;
    }
    setPagando(true);
    try {
      const r = await pagarTarjetasDelPeriodo(periodo, moneda, id);
      toast.success(`Pago único registrado: ${formatMoneda(r.neto, moneda)}`);
      setCuentaId("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo registrar el pago.");
    } finally {
      setPagando(false);
    }
  }

  return (
    <li className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-zinc-200">{periodo}</span>
        <span className="flex items-baseline gap-2">
          <span className="text-xs text-subtle">{aFavor ? "Nada que transferir" : "Total a pagar"}</span>
          <span className="text-base font-semibold tabular-nums text-zinc-50">
            {formatMoneda(Math.max(0, neto), moneda)}
          </span>
        </span>
      </div>
      <ul className="text-xs tabular-nums text-subtle">
        {detalle.map((d) => (
          <li key={d.tarjeta_id}>
            {d.nombre}: {formatMoneda(d.monto, moneda)}
          </li>
        ))}
      </ul>
      <p className="text-xs tabular-nums text-subtle">
        Total tarjetas {formatMoneda(bruto, moneda)}
        {descuento > 0 && <> − suscripciones {formatMoneda(descuento, moneda)}</>}
      </p>
      {!aFavor && (
        <form onSubmit={pagar} className="mt-1 flex flex-wrap items-center gap-2">
          <select
            className={`${inputCls} w-52`}
            aria-label={`Pagar ${periodo} desde`}
            value={cuentaId}
            onChange={(e) => setCuentaId(e.target.value)}
          >
            <option value="">Pagar desde…</option>
            {cuentasMoneda.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
          <button type="submit" disabled={pagando} className={btnGhostCls}>
            Pagar {formatMoneda(neto, moneda)}
          </button>
        </form>
      )}
    </li>
  );
}
