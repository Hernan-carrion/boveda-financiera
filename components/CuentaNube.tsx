"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Loader2, LogIn, LogOut, ShieldCheck } from "lucide-react";
import { alCambiarSesion, cerrarSesion, iniciarSesion, obtenerSesion } from "@/lib/sesion";
import { btnCls, btnGhostCls, Field, inputCls } from "@/components/ui";

/**
 * Inicio de sesión con la cuenta de Supabase. Con la nube cerrada a usuarios
 * anónimos, sin sesión no se puede sincronizar (la app sigue andando local).
 * Al entrar o salir se recarga la app para que la sync arranque con la sesión.
 */
export default function CuentaNube() {
  const [sesion, setSesion] = useState<Session | null | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void obtenerSesion().then((s) => vivo && setSesion(s));
    const dejarDeEscuchar = alCambiarSesion((s) => vivo && setSesion(s));
    return () => {
      vivo = false;
      dejarDeEscuchar();
    };
  }, []);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setTrabajando(true);
    setError(null);
    try {
      await iniciarSesion(email, password);
      setPassword("");
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar sesión.");
      setTrabajando(false);
    }
  }

  async function salir() {
    setTrabajando(true);
    await cerrarSesion();
    window.location.reload();
  }

  if (sesion === undefined) return null;

  if (sesion) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
        <p className="flex items-center gap-2 text-sm text-emerald-200">
          <ShieldCheck size={16} aria-hidden />
          Sesión iniciada como <strong className="break-all">{sesion.user.email}</strong>
        </p>
        <div>
          <button type="button" onClick={salir} disabled={trabajando} className={btnGhostCls}>
            {trabajando ? <Loader2 size={16} className="animate-spin" /> : <LogOut size={16} />}
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={entrar} className="flex flex-col gap-3 rounded-lg border border-line p-3">
      <p className="text-sm text-zinc-300">
        <strong>Iniciá sesión para sincronizar.</strong> La nube sólo acepta tu cuenta: sin sesión, la app
        sigue funcionando en este dispositivo pero no sube ni baja datos.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Email">
          <input
            type="email"
            autoComplete="username"
            className={inputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="Contraseña">
          <input
            type="password"
            autoComplete="current-password"
            className={inputCls}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
      </div>
      <div>
        <button type="submit" disabled={trabajando} className={btnCls}>
          {trabajando ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
          Iniciar sesión
        </button>
      </div>
      {error && (
        <p className="text-xs text-red-400" role="status">
          {error}
        </p>
      )}
    </form>
  );
}
