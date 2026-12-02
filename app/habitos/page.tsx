"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { CircleDot, Flame, LayoutGrid, Plus, X } from "lucide-react";
import { bovedaDB } from "@/lib/db";
import { crearHabito, borrarHabito, marcarHabito } from "@/lib/actions";
import { monthKey, formatMonthLabel, type MonthKey } from "@/lib/historical";
import {
  calcularRacha,
  diaCerrado,
  diasDelMes,
  estadoCelda,
  fechaISOLocal,
  inicioHabito,
  mesVecino,
  type EstadoCelda,
} from "@/lib/habitos";
import { cn } from "@/lib/utils";
import RuedaHabitos from "@/components/RuedaHabitos";
import TrackerHabitos from "@/components/TrackerHabitos";
import { useAhora } from "@/components/useAhora";
import { Card, SectionTitle, Field, EmptyState, inputCls, btnCls, PageHeader, MonthStepper, LoadingState } from "@/components/ui";

// Sin rojo: el rojo está reservado para los días incompletos.
const COLORES_HABITO = ["#a78bfa", "#34d399", "#38bdf8", "#fbbf24", "#f472b6", "#fb923c"];

type Vista = "grilla" | "rueda";

export default function HabitosPage() {
  const [mes, setMes] = useState<MonthKey>(() => monthKey());
  const [vista, setVista] = useState<Vista>("grilla");
  const ahora = useAhora();
  const hoy = fechaISOLocal(ahora);
  const cerrado = diaCerrado(ahora);

  const habitos = useLiveQuery(
    () => bovedaDB.habitos.filter((h) => !h.eliminado && h.activo).toArray(),
    [],
  );
  const registros = useLiveQuery(() => bovedaDB.habito_registros.toArray(), []);

  const celdas = diasDelMes(mes);

  /** habito_id -> fechas marcadas como hechas. */
  const hechasPorHabito = useMemo(() => {
    const out = new Map<number, Set<string>>();
    for (const r of registros ?? []) {
      if (!r.hecho) continue;
      if (!out.has(r.habito_id)) out.set(r.habito_id, new Set());
      out.get(r.habito_id)!.add(r.fecha);
    }
    return out;
  }, [registros]);

  /** habito_id -> primer día en que el hábito "cuenta" (ver `inicioHabito`). */
  const iniciosPorHabito = useMemo(() => {
    const out = new Map<number, string>();
    for (const h of habitos ?? []) {
      if (h.id != null) out.set(h.id, inicioHabito(h, hechasPorHabito.get(h.id) ?? [], hoy));
    }
    return out;
  }, [habitos, hechasPorHabito, hoy]);

  function estadoDe(habitoId: number, fecha: string): EstadoCelda {
    return estadoCelda({
      fecha,
      hecho: hechasPorHabito.get(habitoId)?.has(fecha) ?? false,
      inicio: iniciosPorHabito.get(habitoId) ?? hoy,
      hoy,
      cerrado,
    });
  }

  async function tocar(habitoId: number, fecha: string) {
    const hecho = hechasPorHabito.get(habitoId)?.has(fecha) ?? false;
    if (!hecho && fecha > hoy) return; // un día que todavía no llegó no se puede adelantar
    await marcarHabito(habitoId, fecha, !hecho);
  }

  async function eliminar(id: number, nombre: string) {
    if (!window.confirm(`¿Eliminar el hábito "${nombre}"?`)) return;
    await borrarHabito(id);
  }

  const cargando = habitos === undefined || registros === undefined;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        href="/habitos"
        description="Marcá cada día con un click. Si a las 23:58 no marcaste nada, queda en rojo."
        actions={
          <>
            <SelectorVista vista={vista} onCambiar={setVista} />
            <MonthStepper
              label={formatMonthLabel(mes)}
              onPrev={() => setMes((m) => mesVecino(m, -1))}
              onNext={() => setMes((m) => mesVecino(m, 1))}
            />
          </>
        }
      />
      <section>
        <SectionTitle>Nuevo hábito</SectionTitle>
        <NuevoHabitoForm />
      </section>

      <section>
        {cargando ? (
          <LoadingState />
        ) : habitos.length === 0 ? (
          <EmptyState>Todavía no creaste hábitos.</EmptyState>
        ) : (
          <>
            {vista === "grilla" ? (
              <TrackerHabitos
                habitos={habitos}
                celdas={celdas}
                hoy={hoy}
                estadoDe={estadoDe}
                onTocar={tocar}
              />
            ) : (
              <Card>
                <RuedaHabitos
                  habitos={habitos}
                  celdas={celdas}
                  estadoDe={estadoDe}
                  onTocar={tocar}
                />
              </Card>
            )}

            <div className="mt-3 flex flex-col gap-2">
              {habitos.map((h) => {
                const racha = calcularRacha(
                  hechasPorHabito.get(h.id ?? -1) ?? new Set<string>(),
                  ahora,
                );
                return (
                  <div
                    key={h.id}
                    className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2.5"
                  >
                    <span
                      className="size-3 shrink-0 rounded-full"
                      style={{ background: h.color_hex }}
                    />
                    <span className="flex-1 truncate text-sm text-zinc-200">{h.nombre}</span>
                    {racha > 0 && (
                      <span className="flex items-center gap-1 text-xs text-amber-400">
                        <Flame size={13} />
                        {racha} día{racha === 1 ? "" : "s"}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => h.id != null && eliminar(h.id, h.nombre)}
                      aria-label="Eliminar hábito"
                      className="text-subtle transition-colors hover:text-red-400"
                    >
                      <X size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function SelectorVista({
  vista,
  onCambiar,
}: {
  vista: Vista;
  onCambiar: (v: Vista) => void;
}) {
  const opciones: { valor: Vista; etiqueta: string; Icono: typeof LayoutGrid }[] = [
    { valor: "grilla", etiqueta: "Grilla", Icono: LayoutGrid },
    { valor: "rueda", etiqueta: "Rueda", Icono: CircleDot },
  ];
  return (
    <div
      role="group"
      aria-label="Vista del tracker"
      className="inline-flex items-center gap-1 rounded-full border border-line bg-surface p-1"
    >
      {opciones.map(({ valor, etiqueta, Icono }) => (
        <button
          key={valor}
          type="button"
          aria-pressed={vista === valor}
          onClick={() => onCambiar(valor)}
          className={cn(
            "flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors duration-150",
            vista === valor
              ? "bg-violet-500/15 text-violet-200"
              : "text-muted hover:bg-white/10 hover:text-zinc-100",
          )}
        >
          <Icono size={15} aria-hidden />
          {etiqueta}
        </button>
      ))}
    </div>
  );
}

function NuevoHabitoForm() {
  const [nombre, setNombre] = useState("");
  const [color, setColor] = useState(COLORES_HABITO[0]);
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await crearHabito({ nombre, color_hex: color });
      setNombre("");
      setMsg("Hábito creado ✓");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "No se pudo crear.");
    }
  }

  return (
    <Card>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <Field label="Nuevo hábito">
            <input
              className={inputCls}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Tomar 2L de agua, leer 20 minutos…"
            />
          </Field>
        </div>
        <div className="flex items-center gap-1.5">
          {COLORES_HABITO.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={`Color ${c}`}
              className={cn(
                "size-6 rounded-full border-2 transition-transform",
                color === c ? "scale-110 border-zinc-100" : "border-transparent",
              )}
              style={{ background: c }}
            />
          ))}
        </div>
        <button type="submit" className={btnCls}>
          <Plus size={16} />
          Crear
        </button>
      </form>
      {msg && <p className="mt-3 text-xs text-zinc-400">{msg}</p>}
    </Card>
  );
}
