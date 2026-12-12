"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import { Loader2, LogIn, LogOut, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import {
  alCambiarSesion,
  cerrarSesion,
  iniciarSesion,
  LARGO_MINIMO_PASSWORD,
  obtenerSesion,
  pedirRecuperacion,
  registrarse,
} from "@/lib/sesion";
import { eliminarMiCuenta } from "@/lib/cuenta";
import { btnCls, btnGhostCls, Field, inputCls } from "@/components/ui";

type Modo = "entrar" | "registro" | "olvido";

/**
 * Cuenta de la nube: iniciar sesión, crear cuenta, recuperar la contraseña,
 * cerrar sesión y eliminar la cuenta. Cada cuenta ve sólo sus datos. Al entrar
 * o salir se recarga la app para que arranque con la base de esa cuenta.
 */
export default function CuentaNube() {
  const [sesion, setSesion] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    let vivo = true;
    void obtenerSesion().then((s) => vivo && setSesion(s));
    const dejarDeEscuchar = alCambiarSesion((s) => vivo && setSesion(s));
    return () => {
      vivo = false;
      dejarDeEscuchar();
    };
  }, []);

  if (sesion === undefined) return null;
  return sesion ? <SesionAbierta email={sesion.user.email ?? ""} /> : <FormularioAcceso />;
}

function SesionAbierta({ email }: { email: string }) {
  const [trabajando, setTrabajando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [confirmacion, setConfirmacion] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function salir() {
    setTrabajando(true);
    await cerrarSesion();
    window.location.reload();
  }

  async function eliminar() {
    setTrabajando(true);
    setError(null);
    try {
      await eliminarMiCuenta();
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar la cuenta.");
      setTrabajando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
      <p className="flex items-center gap-2 text-sm text-emerald-200">
        <ShieldCheck size={16} aria-hidden />
        Sesión iniciada como <strong className="break-all">{email}</strong>
      </p>
      <div>
        <button type="button" onClick={salir} disabled={trabajando} className={btnGhostCls}>
          {trabajando ? <Loader2 size={16} className="animate-spin" /> : <LogOut size={16} />}
          Cerrar sesión
        </button>
      </div>

      <div className="border-t border-emerald-500/20 pt-3">
        {!eliminando ? (
          <button type="button" onClick={() => setEliminando(true)} className="text-xs text-red-300 underline-offset-4 hover:underline">
            Eliminar mi cuenta y mis datos…
          </button>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-red-200">
              Se borran para siempre tu cuenta y todos tus datos, en la nube y en este dispositivo. No se puede
              deshacer. Antes, exportá un backup si querés conservarlos. Para confirmar, escribí{" "}
              <strong>ELIMINAR</strong>.
            </p>
            <input
              aria-label="Confirmación para eliminar la cuenta"
              className={inputCls}
              value={confirmacion}
              onChange={(e) => setConfirmacion(e.target.value)}
              autoComplete="off"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={eliminar}
                disabled={trabajando || confirmacion.trim() !== "ELIMINAR"}
                className={btnCls}
              >
                {trabajando ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                Eliminar definitivamente
              </button>
              <button type="button" onClick={() => setEliminando(false)} disabled={trabajando} className={btnGhostCls}>
                Cancelar
              </button>
            </div>
          </div>
        )}
        {error && (
          <p className="mt-2 text-xs text-red-400" role="status">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

/** Recarga con la cuenta ya abierta; desde /acceso además lleva a la portada. */
function entrarALaApp() {
  if (/\/acceso\/?$/.test(window.location.pathname)) {
    window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/`);
  } else {
    window.location.reload();
  }
}

function FormularioAcceso() {
  const [modo, setModo] = useState<Modo>("entrar");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [acepta, setAcepta] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  function cambiarModo(nuevo: Modo) {
    setModo(nuevo);
    setError(null);
    setAviso(null);
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setTrabajando(true);
    setError(null);
    setAviso(null);
    try {
      if (modo === "entrar") {
        await iniciarSesion(email, password);
        setPassword("");
        entrarALaApp();
        return;
      }
      if (modo === "registro") {
        const resultado = await registrarse(email, password);
        setPassword("");
        if (resultado === "listo") {
          entrarALaApp();
          return;
        }
        setAviso("Listo. Te mandamos un correo: abrí el enlace para confirmar tu cuenta y después iniciá sesión.");
      } else {
        await pedirRecuperacion(email);
        setAviso("Si ese email tiene una cuenta, te mandamos un enlace para elegir una contraseña nueva.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo completar la acción.");
    }
    setTrabajando(false);
  }

  const titulo =
    modo === "entrar" ? "Iniciá sesión." : modo === "registro" ? "Creá tu cuenta." : "Recuperá tu contraseña.";
  const explicacion =
    modo === "entrar"
      ? "Cada cuenta ve sólo sus propios datos."
      : modo === "registro"
        ? "Con tu cuenta tus datos quedan respaldados en la nube y los ves desde cualquier dispositivo. Nadie más puede verlos."
        : "Escribí tu email y te mandamos un enlace para elegir una contraseña nueva.";

  return (
    <form onSubmit={enviar} className="flex flex-col gap-3 rounded-lg border border-line p-3">
      <p className="text-sm text-zinc-300">
        <strong>{titulo}</strong> {explicacion}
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
        {modo !== "olvido" && (
          <Field label={modo === "registro" ? `Contraseña (mínimo ${LARGO_MINIMO_PASSWORD} caracteres)` : "Contraseña"}>
            <input
              type="password"
              autoComplete={modo === "registro" ? "new-password" : "current-password"}
              className={inputCls}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
        )}
      </div>
      {modo === "registro" && (
        <label className="flex items-start gap-2 text-xs text-zinc-300">
          <input type="checkbox" className="mt-0.5 size-4" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} />
          <span>
            Soy mayor de 18 años y acepto los{" "}
            <Link href="/legal/terminos" className="underline underline-offset-4">
              términos de uso
            </Link>{" "}
            y la{" "}
            <Link href="/legal/privacidad" className="underline underline-offset-4">
              política de privacidad
            </Link>
            .
          </span>
        </label>
      )}
      <div>
        <button type="submit" disabled={trabajando || (modo === "registro" && !acepta)} className={btnCls}>
          {trabajando ? (
            <Loader2 size={16} className="animate-spin" />
          ) : modo === "registro" ? (
            <UserPlus size={16} />
          ) : (
            <LogIn size={16} />
          )}
          {modo === "entrar" ? "Iniciar sesión" : modo === "registro" ? "Crear cuenta" : "Enviar enlace"}
        </button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {modo !== "entrar" && (
          <button type="button" onClick={() => cambiarModo("entrar")} className="text-zinc-300 underline-offset-4 hover:underline">
            Ya tengo cuenta
          </button>
        )}
        {modo !== "registro" && (
          <button type="button" onClick={() => cambiarModo("registro")} className="text-zinc-300 underline-offset-4 hover:underline">
            Crear una cuenta
          </button>
        )}
        {modo === "entrar" && (
          <button type="button" onClick={() => cambiarModo("olvido")} className="text-zinc-300 underline-offset-4 hover:underline">
            Olvidé mi contraseña
          </button>
        )}
      </div>
      {aviso && (
        <p className="text-xs text-emerald-300" role="status">
          {aviso}
        </p>
      )}
      {error && (
        <p className="text-xs text-red-400" role="status">
          {error}
        </p>
      )}
    </form>
  );
}
