"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Lock } from "lucide-react";
import {
  debeBloquear,
  esperaRestante,
  hayPin,
  limpiarFallos,
  registrarFallo,
  verificarPin,
} from "@/lib/pinLock";

/**
 * Tapa la app con una pantalla de PIN si hay uno configurado: al abrirla y
 * cada vez que vuelve de segundo plano tras más de un minuto. Mientras está
 * bloqueada no se renderiza nada de la app (los datos no quedan en el DOM).
 */
export default function PinGate({ children }: { children: React.ReactNode }) {
  // false en el servidor y en la hidratación, true después: recién ahí se mira el PIN.
  const montada = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [bloqueada, setBloqueada] = useState(() => hayPin());
  const ocultoDesde = useRef<number | null>(null);

  useEffect(() => {
    const alCambiarVisibilidad = () => {
      if (document.visibilityState === "hidden") {
        ocultoDesde.current = Date.now();
        return;
      }
      if (hayPin() && debeBloquear(ocultoDesde.current, Date.now())) setBloqueada(true);
      ocultoDesde.current = null;
    };
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    return () => document.removeEventListener("visibilitychange", alCambiarVisibilidad);
  }, []);

  if (!montada) return <div className="invisible">{children}</div>;
  if (bloqueada) return <PantallaPin onDesbloquear={() => setBloqueada(false)} />;
  return <>{children}</>;
}

function PantallaPin({ onDesbloquear }: { onDesbloquear: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);
  const [espera, setEspera] = useState(() => esperaRestante(Date.now()));
  const [verificando, setVerificando] = useState(false);

  useEffect(() => {
    if (espera <= 0) return;
    const t = setInterval(() => setEspera(esperaRestante(Date.now())), 1000);
    return () => clearInterval(t);
  }, [espera]);

  const probar = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (espera > 0 || verificando) return;
      setVerificando(true);
      const ok = await verificarPin(pin);
      setVerificando(false);
      if (ok) {
        limpiarFallos();
        onDesbloquear();
        return;
      }
      registrarFallo(Date.now());
      setEspera(esperaRestante(Date.now()));
      setError(true);
      setPin("");
    },
    [espera, verificando, pin, onDesbloquear],
  );

  return (
    <main className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5 bg-zinc-950 px-6">
      <Lock size={32} className="text-zinc-400" aria-hidden />
      <h1 className="text-lg font-semibold text-zinc-100">Huella bloqueada</h1>
      <form onSubmit={probar} className="flex w-full max-w-xs flex-col items-center gap-3">
        <label htmlFor="pin" className="sr-only">
          PIN
        </label>
        <input
          id="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          maxLength={8}
          value={pin}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, ""));
            setError(false);
          }}
          placeholder="PIN"
          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-center text-2xl tracking-[0.5em] text-zinc-50 outline-none focus:border-zinc-400"
        />
        <button
          type="submit"
          disabled={pin.length < 4 || espera > 0 || verificando}
          className="w-full rounded-xl bg-zinc-100 px-4 py-3 font-medium text-zinc-900 disabled:opacity-40"
        >
          Desbloquear
        </button>
        <p role="alert" className="min-h-5 text-sm text-red-400">
          {espera > 0 ? `Demasiados intentos. Esperá ${espera} s.` : error ? "PIN incorrecto." : ""}
        </p>
      </form>
    </main>
  );
}
