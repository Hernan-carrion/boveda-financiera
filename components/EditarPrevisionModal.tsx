"use client";

import type { Prevision } from "@/lib/db";
import { actualizarPrevision, borrarPrevision } from "@/lib/previsionesActions";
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
      )}
    </Modal>
  );
}
