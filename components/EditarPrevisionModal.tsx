"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowRightLeft } from "lucide-react";
import { bovedaDB, type Prevision } from "@/lib/db";
import {
  actualizarPrevision,
  borrarPrevision,
  registrarPrevisionComoMovimiento,
} from "@/lib/previsionesActions";
import { formatMonedaCompact } from "@/lib/utils";
import { btnGhostCls, Field, inputCls } from "@/components/ui";
import Modal from "@/components/Modal";
import PrevisionForm from "@/components/PrevisionForm";

/** Mismo patrón que EditarRecordatorioModal. */
export default function EditarPrevisionModal({
  prevision,
  onClose,
}: {
  prevision: Prevision | null;
  onClose: () => void;
}) {
  return (
    <Modal open={!!prevision} title="Editar previsión" onClose={onClose}>
      {prevision && prevision.id != null && (
        <div className="flex flex-col gap-5">
          <PrevisionForm
            key={prevision.id}
            fechaInicial={prevision.fecha}
            prevision={prevision}
            etiquetaBoton="Guardar cambios"
            onGuardar={async (datos) => {
              await actualizarPrevision(prevision.id!, datos);
              onClose();
            }}
            onEliminar={async () => {
              if (!window.confirm(`¿Eliminar "${prevision.titulo}"?`)) return;
              await borrarPrevision(prevision.id!);
              onClose();
            }}
          />
          <RegistrarComoMovimiento prevision={prevision} onListo={onClose} />
        </div>
      )}
    </Modal>
  );
}

/** Convierte la previsión en un movimiento real en la cuenta elegida (sólo gastos e ingresos). */
function RegistrarComoMovimiento({
  prevision,
  onListo,
}: {
  prevision: Prevision;
  onListo: () => void;
}) {
  const cuentas = useLiveQuery(
    () => bovedaDB.cuentas.filter((c) => c.moneda === prevision.moneda).toArray(),
    [prevision.moneda],
  );
  const [cuentaId, setCuentaId] = useState<string>("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const registrable = prevision.tipo === "gasto" || prevision.tipo === "ingreso";
  const yaCumplida = prevision.repetir === "ninguna" && !!prevision.cumplida;
  if (!registrable) return null;

  if (yaCumplida) {
    return <p className="border-t border-line pt-4 text-xs text-subtle">Esta previsión ya está cumplida.</p>;
  }

  const elegida = cuentaId || (cuentas?.[0]?.id != null ? String(cuentas[0].id) : "");

  async function registrar() {
    if (prevision.id == null || !elegida) return;
    setGuardando(true);
    setError(null);
    try {
      await registrarPrevisionComoMovimiento(prevision.id, Number(elegida));
      onListo();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo registrar.");
    } finally {
      setGuardando(false);
    }
  }

  const verbo = prevision.tipo === "gasto" ? "Descontar" : "Sumar";
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <p className="text-sm font-medium text-zinc-200">Ya pasó: registrarlo como movimiento</p>
      <p className="text-xs text-subtle">
        {verbo} {formatMonedaCompact(prevision.monto, prevision.moneda)} de la cuenta elegida y marcar la
        previsión como cumplida.
        {prevision.repetir !== "ninguna" && " Como se repite, queda lista para el mes que viene."}
      </p>
      <Field label="Cuenta">
        <select className={inputCls} value={elegida} onChange={(e) => setCuentaId(e.target.value)}>
          {(cuentas ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </Field>
      <button type="button" onClick={registrar} disabled={guardando || !elegida} className={btnGhostCls}>
        <ArrowRightLeft size={16} />
        {guardando ? "Registrando…" : "Registrar movimiento"}
      </button>
      {error && (
        <p className="text-xs text-red-400" role="status">
          {error}
        </p>
      )}
    </div>
  );
}
