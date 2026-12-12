"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import CuentaNube from "@/components/CuentaNube";
import { btnCls, Field, inputCls } from "@/components/ui";
import {
  abrirSesionDeEnlace,
  cambiarContrasena,
  LARGO_MINIMO_PASSWORD,
  leerEnlaceDeAcceso,
  obtenerSesion,
  type EnlaceDeAcceso,
} from "@/lib/sesion";

/**
 * El # se lee y se borra de la URL una sola vez: si la página se vuelve a montar
 * (modo estricto de React, cambios del árbol) la lectura anterior se conserva.
 */
let enlaceLeido: EnlaceDeAcceso | null = null;
function leerEnlaceUnaVez(): EnlaceDeAcceso {
  if (!enlaceLeido || window.location.hash) enlaceLeido = leerEnlaceDeAcceso(window.location.hash);
  return enlaceLeido;
}

/** Marca que sobrevive a la recarga: hay que elegir la contraseña nueva. */
const CLAVE_RECUPERANDO = "huella_recuperando";

/**
 * Destino de los enlaces de los correos de Supabase (confirmar la cuenta y
 * recuperar la contraseña). Los datos vienen en el # de la URL.
 */
export default function AccesoPage() {
  const [recuperando, setRecuperando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    // En una microtarea: así los setState no corren de forma síncrona dentro del efecto.
    void Promise.resolve().then(() => {
    const leido = leerEnlaceUnaVez();
    // El # lleva tokens: se saca de la URL apenas se lee.
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    if (leido.tipo === "error") setError(leido.mensaje ?? null);
    if (leido.tipo === "confirmacion") {
      void abrirSesionDeEnlace(leido)
        .then(() => window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/`))
        .catch((e) => setError(e instanceof Error ? e.message : "No se pudo abrir el enlace."));
    }
    if (leido.tipo === "recuperacion") {
      // Se recarga con la sesión ya abierta: recién así la app usa la base local
      // de ESTA cuenta y no la que estaba cargada antes del enlace.
      void abrirSesionDeEnlace(leido)
        .then(() => {
          window.sessionStorage.setItem(CLAVE_RECUPERANDO, "1");
          window.location.reload();
        })
        .catch((e) => setError(e instanceof Error ? e.message : "No se pudo abrir el enlace."));
    }
    if (leido.tipo === "ninguno" && window.sessionStorage.getItem(CLAVE_RECUPERANDO) === "1") {
      void obtenerSesion().then((sesion) => sesion && setRecuperando(true));
    }
    setListo(true);
    });
  }, []);

  if (!listo) return null;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-xl font-semibold">Tu cuenta</h1>
      {error && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-300" role="alert">
          {error}
        </p>
      )}
      {recuperando ? <NuevaContrasena /> : <CuentaNube />}
    </div>
  );
}

function NuevaContrasena() {
  const [password, setPassword] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setTrabajando(true);
    setError(null);
    try {
      await cambiarContrasena(password);
      window.sessionStorage.removeItem(CLAVE_RECUPERANDO);
      window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar la contraseña.");
      setTrabajando(false);
    }
  }

  return (
    <form onSubmit={guardar} className="flex flex-col gap-3 rounded-lg border border-line p-3">
      <p className="text-sm text-zinc-300">
        <strong>Elegí tu contraseña nueva.</strong>
      </p>
      <Field label={`Contraseña nueva (mínimo ${LARGO_MINIMO_PASSWORD} caracteres)`}>
        <input
          type="password"
          autoComplete="new-password"
          className={inputCls}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      <div>
        <button type="submit" disabled={trabajando} className={btnCls}>
          {trabajando && <Loader2 size={16} className="animate-spin" />}
          Guardar contraseña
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
