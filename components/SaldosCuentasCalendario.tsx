"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card } from "@/components/ui";
import { ajustarSaldoCuenta } from "@/lib/arqueo";
import type { Cuenta } from "@/lib/db";
import { formatMoneda } from "@/lib/utils";

/**
 * Los saldos reales de las cuentas, los mismos que muestra el dashboard: de ahí
 * parte la proyección del calendario. Si no coinciden con lo que ves en
 * Mercado Pago, se ajustan acá mismo y el calendario se recalcula.
 */
export function SaldosCuentasCalendario({ cuentas }: { cuentas: Cuenta[] }) {
  if (cuentas.length === 0) return null;
  return (
    <Card className="mb-3 p-4">
      <p className="text-xs uppercase tracking-wide text-subtle">
        Saldos de tus cuentas (los mismos del dashboard)
      </p>
      <div className="mt-2 flex flex-col gap-2">
        {cuentas.map((c) => (
          <FilaCuenta key={c.id} cuenta={c} />
        ))}
      </div>
    </Card>
  );
}

function FilaCuenta({ cuenta }: { cuenta: Cuenta }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState("");

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (cuenta.id == null || valor.trim() === "") return;
    try {
      const r = await ajustarSaldoCuenta(cuenta.id, Number(valor));
      toast.success(
        r.diferencia === 0
          ? "El saldo ya coincidía"
          : `Saldo de ${cuenta.nombre} ajustado (${formatMoneda(r.diferencia, cuenta.moneda)})`,
      );
      setEditando(false);
      setValor("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo ajustar el saldo.");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="min-w-36 text-sm text-zinc-200">{cuenta.nombre}</span>
      <span
        className={`text-sm font-semibold tabular-nums ${cuenta.saldo < 0 ? "text-red-400" : "text-zinc-50"}`}
      >
        {formatMoneda(cuenta.saldo, cuenta.moneda)}
      </span>
      {editando ? (
        <form onSubmit={guardar} className="ml-auto flex items-center gap-2">
          <input
            type="number"
            step="0.01"
            autoFocus
            aria-label={`Saldo real de ${cuenta.nombre}`}
            className="w-32 rounded-md border border-line bg-transparent px-2 py-1 text-sm"
            placeholder="Saldo real"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
          />
          <button type="submit" className="text-xs text-emerald-400">
            Guardar
          </button>
          <button type="button" className="text-xs text-subtle" onClick={() => setEditando(false)}>
            Cancelar
          </button>
        </form>
      ) : (
        <button type="button" className="ml-auto text-xs text-sky-400" onClick={() => setEditando(true)}>
          Ajustar saldo
        </button>
      )}
    </div>
  );
}
