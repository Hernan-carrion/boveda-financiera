"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { toast } from "sonner";
import { getConfig, setConfig } from "@/lib/config";
import { crearPrevision } from "@/lib/previsionesActions";
import { fechaDeSugerida, sugeridasPendientes, type SugeridaArgentina } from "@/lib/previsionesSugeridas";
import type { Prevision } from "@/lib/db";
import { btnCls, btnGhostCls, Card, inputCls, SectionTitle } from "@/components/ui";
import { diaCorto } from "@/components/FilaOcurrencia";

const CLAVE_DESCARTADAS = "sugeridas_descartadas";

async function leerDescartadas(): Promise<string[]> {
  try {
    const lista: unknown = JSON.parse((await getConfig(CLAVE_DESCARTADAS)) ?? "[]");
    return Array.isArray(lista) ? lista.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Calendario: previsiones típicas de Argentina (aguinaldo, monotributo) para agregar con el monto. */
export default function SugeridasArgentina({ previsiones }: { previsiones: Prevision[] }) {
  const descartadas = useLiveQuery(leerDescartadas, []);
  const [montos, setMontos] = useState<Record<string, string>>({});
  if (descartadas === undefined) return null;

  const pendientes = sugeridasPendientes(previsiones, descartadas);
  if (pendientes.length === 0) return null;

  async function agregar(s: SugeridaArgentina) {
    try {
      await crearPrevision({
        tipo: s.tipo,
        titulo: s.titulo,
        fecha: fechaDeSugerida(s),
        monto: Number(montos[s.id]),
        moneda: "ARS",
        repetir: s.repetir,
      });
      toast.success(`Agregado: ${s.titulo}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo agregar.");
    }
  }

  async function descartar(s: SugeridaArgentina) {
    await setConfig(CLAVE_DESCARTADAS, JSON.stringify([...(descartadas ?? []), s.id]));
  }

  return (
    <section>
      <SectionTitle>Sugeridas para Argentina</SectionTitle>
      <div className="flex flex-col gap-3">
        {pendientes.map((s) => (
          <Card key={s.id} className="flex flex-wrap items-center gap-3">
            <div className="min-w-48 flex-1">
              <p className="text-sm font-medium text-zinc-200">{s.titulo}</p>
              <p className="text-xs text-subtle">
                {s.detalle} Próxima: {diaCorto(fechaDeSugerida(s))}.
              </p>
            </div>
            <input
              type="number"
              min={0}
              inputMode="decimal"
              className={`${inputCls} w-32`}
              placeholder="Monto"
              aria-label={`Monto de ${s.titulo}`}
              value={montos[s.id] ?? ""}
              onChange={(e) => setMontos((m) => ({ ...m, [s.id]: e.target.value }))}
            />
            <button type="button" className={btnCls} disabled={!(Number(montos[s.id]) > 0)} onClick={() => void agregar(s)}>
              Agregar
            </button>
            <button type="button" className={btnGhostCls} onClick={() => void descartar(s)}>
              No me aplica
            </button>
          </Card>
        ))}
      </div>
    </section>
  );
}
