"use client";

import { useState, useSyncExternalStore } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Lock, History } from "lucide-react";
import { hayPin, establecerPin, quitarPin, verificarPin, pinValido, PIN_MIN, PIN_MAX } from "@/lib/pinLock";
import {
  activarRespaldoAutomatico,
  listarRespaldos,
  respaldoAutomaticoActivo,
  restaurarRespaldo,
  MAX_RESPALDOS,
} from "@/lib/backupAuto";
import { Card, SectionTitle, inputCls, btnCls, btnGhostCls } from "@/components/ui";
import Interruptor from "@/components/Interruptor";

/** Bloqueo con PIN (sólo en este dispositivo) y copias automáticas diarias. */
export default function SeguridadSection() {
  return (
    <>
      <PinSection />
      <RespaldoAutomaticoSection />
    </>
  );
}

/** El PIN vive en localStorage: se lee con useSyncExternalStore para no desfasar la hidratación (el servidor no lo ve). */
const oyentes = new Set<() => void>();
const avisarCambioPin = () => oyentes.forEach((f) => f());
function suscribirPin(f: () => void) {
  oyentes.add(f);
  return () => void oyentes.delete(f);
}

function PinSection() {
  const activo = useSyncExternalStore(suscribirPin, hayPin, () => false);
  const [nuevo, setNuevo] = useState("");
  const [actual, setActual] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    try {
      // Cambiar o quitar un PIN existente exige saber el actual.
      if (activo && !(await verificarPin(actual))) throw new Error("El PIN actual no coincide.");
      await establecerPin(nuevo);
      avisarCambioPin();
      setNuevo("");
      setActual("");
      setMsg("PIN guardado ✓ — se pide al abrir la app y al volver tras 1 minuto.");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "No se pudo guardar el PIN.");
    }
  }

  async function quitar() {
    if (!(await verificarPin(actual))) {
      setMsg("Escribí el PIN actual para quitarlo.");
      return;
    }
    quitarPin();
    avisarCambioPin();
    setActual("");
    setMsg("PIN quitado.");
  }

  return (
    <section>
      <SectionTitle>Bloqueo con PIN</SectionTitle>
      <Card className="flex flex-col gap-3">
        <p className="text-sm text-zinc-400">
          Tapa la app con un PIN al abrirla y al volver de segundo plano. Es un bloqueo de pantalla: los datos siguen
          guardados sin cifrar en este dispositivo, y el PIN no se sincroniza (se configura en cada uno).
        </p>
        <form onSubmit={guardar} className="flex flex-wrap items-center gap-2">
          {activo && (
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={PIN_MAX}
              className={`${inputCls} w-36`}
              placeholder="PIN actual"
              aria-label="PIN actual"
              value={actual}
              onChange={(e) => setActual(e.target.value.replace(/\D/g, ""))}
            />
          )}
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={PIN_MAX}
            className={`${inputCls} w-36`}
            placeholder={activo ? "PIN nuevo" : `PIN (${PIN_MIN}-${PIN_MAX} números)`}
            aria-label="PIN nuevo"
            value={nuevo}
            onChange={(e) => setNuevo(e.target.value.replace(/\D/g, ""))}
          />
          <button type="submit" className={btnCls} disabled={!pinValido(nuevo)}>
            <Lock size={16} />
            {activo ? "Cambiar PIN" : "Activar PIN"}
          </button>
          {activo && (
            <button type="button" onClick={quitar} className={btnGhostCls}>
              Quitar PIN
            </button>
          )}
        </form>
        {msg && <p className="text-xs text-zinc-400">{msg}</p>}
      </Card>
    </section>
  );
}

function RespaldoAutomaticoSection() {
  const activo = useLiveQuery(() => respaldoAutomaticoActivo(), []);
  const [version, setVersion] = useState(0);
  const copias = useLiveQuery(() => listarRespaldos(), [version]);
  const [msg, setMsg] = useState<string | null>(null);

  async function restaurar(dia: string) {
    if (!window.confirm(`Esto reemplaza tus datos actuales por los del ${dia}. ¿Seguir?`)) return;
    try {
      await restaurarRespaldo(dia);
      setMsg("Copia restaurada ✓ — recargando…");
      setTimeout(() => window.location.reload(), 800);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "No se pudo restaurar.");
    }
  }

  return (
    <section>
      <SectionTitle>Copias automáticas</SectionTitle>
      <Card className="flex flex-col gap-3">
        <p className="text-sm text-zinc-400">
          Una vez por día, al abrir la app, se guarda una copia de todos tus datos en este dispositivo (las últimas{" "}
          {MAX_RESPALDOS}). Sirve para deshacer un borrado o una importación equivocada; no reemplaza exportar el JSON
          ni la sincronización si perdés el dispositivo.
        </p>
        <Interruptor
          activo={activo ?? true}
          disabled={activo == null}
          onCambiar={async (v) => {
            await activarRespaldoAutomatico(v);
            setVersion((n) => n + 1);
          }}
          titulo="Copia automática diaria"
        />
        {copias && copias.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {copias.map((c) => (
              <li key={c.dia} className="flex items-center justify-between gap-2 text-sm text-zinc-300">
                <span>
                  {c.dia} <span className="text-xs text-subtle">· {c.movimientos} movimientos</span>
                </span>
                <button onClick={() => restaurar(c.dia)} className={btnGhostCls}>
                  <History size={16} />
                  Restaurar
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-subtle">Todavía no hay copias guardadas.</p>
        )}
        {msg && <p className="text-xs text-zinc-400">{msg}</p>}
      </Card>
    </section>
  );
}
