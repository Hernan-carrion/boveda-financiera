"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabaseEnabled } from "@/lib/supabase";
import { alCambiarSesion, leerEnlaceDeAcceso, obtenerSesion } from "@/lib/sesion";
import {
  clavePorUsuario,
  debePedirCuenta,
  duenoDeDatosPrevios,
  fijarUsuarioActivo,
  requiereCambioDeBase,
  usuarioActivo,
} from "@/lib/usuarioLocal";
import { datosPreviosDelDispositivo, moverDatosPrevios, type ResumenDatosPrevios } from "@/lib/datosPrevios";
import { btnCls, btnGhostCls } from "@/components/ui";
import CuentaNube from "@/components/CuentaNube";
import { esPaginaPublica } from "@/lib/legal";

const CLAVE_IGNORADOS = "huella_datos_previos_ignorados";

/**
 * Asegura que la app trabaje con la base local del usuario que tiene la sesión
 * abierta. Si la sesión es de otra cuenta que la última usada en este
 * dispositivo, cambia de base y recarga ANTES de renderizar nada: así ni la
 * sincronización ni las pantallas llegan a tocar datos de otro usuario.
 *
 * Además ofrece, una sola vez y sólo al primer usuario del dispositivo, traer
 * los datos que había antes de que existieran las cuentas.
 */
export default function GuardiaUsuario({ children }: { children: React.ReactNode }) {
  const [listo, setListo] = useState(!supabaseEnabled);
  const [pedirCuenta, setPedirCuenta] = useState(false);
  const ruta = usePathname();
  const enPantallaDeAcceso = esPaginaPublica(ruta ?? "");

  useEffect(() => {
    if (!supabaseEnabled) return;
    // Si Supabase devuelve el enlace de un correo a otra página (por ejemplo a la
    // portada, cuando /acceso no está en las Redirect URLs), se lleva a /acceso.
    if (!/\/acceso\/?$/.test(window.location.pathname) && leerEnlaceDeAcceso(window.location.hash).tipo !== "ninguno") {
      window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/acceso/${window.location.hash}`);
      return;
    }
    let vivo = true;
    void obtenerSesion()
      .then((sesion) => {
        const uid = sesion?.user.id;
        if (uid && requiereCambioDeBase(uid)) {
          fijarUsuarioActivo(uid);
          window.location.reload();
          return;
        }
        if (!vivo) return;
        setPedirCuenta(
          debePedirCuenta({
            nubeConfigurada: supabaseEnabled,
            tieneSesion: Boolean(uid),
            hayUsuarioPrevio: usuarioActivo() !== null,
            enLinea: navigator.onLine,
            enPantallaDeAcceso,
          }),
        );
        setListo(true);
      })
      .catch(() => vivo && setListo(true));
    return () => {
      vivo = false;
    };
  }, [enPantallaDeAcceso]);

  // Si la sesión se cae con la app abierta (contraseña cambiada, token revocado),
  // se recarga para pedir la cuenta en vez de seguir sincronizando sin sesión.
  useEffect(() => {
    let teniaSesion = false;
    return alCambiarSesion((sesion) => {
      if (sesion) teniaSesion = true;
      else if (teniaSesion) window.location.reload();
    });
  }, []);

  if (!listo) return null;
  if (pedirCuenta) return <PantallaDeCuenta />;
  return (
    <>
      <OfertaDatosPrevios />
      {children}
    </>
  );
}

function PantallaDeCuenta() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4 py-10">
      <h1 className="text-2xl font-semibold">Huella</h1>
      <p className="text-sm text-zinc-400">
        Entrá con tu cuenta o creá una: tus datos quedan guardados a tu nombre y nadie más los ve. Si te olvidás la
        contraseña, te mandamos un enlace al email para elegir otra.
      </p>
      <CuentaNube />
    </main>
  );
}

function OfertaDatosPrevios() {
  const [resumen, setResumen] = useState<ResumenDatosPrevios | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  useEffect(() => {
    const uid = usuarioActivo();
    if (!uid || duenoDeDatosPrevios(uid) !== uid) return;
    if (window.localStorage.getItem(clavePorUsuario(CLAVE_IGNORADOS)) === "1") return;
    let vivo = true;
    void datosPreviosDelDispositivo()
      .then((r) => vivo && setResumen(r))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  if (!resumen) return null;

  async function traer() {
    setTrabajando(true);
    try {
      await moverDatosPrevios();
      toast.success("Datos traídos a tu cuenta");
      window.location.reload();
    } catch (err) {
      setTrabajando(false);
      toast.error("No se pudieron traer los datos", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  function noTraer() {
    window.localStorage.setItem(clavePorUsuario(CLAVE_IGNORADOS), "1");
    setResumen(null);
  }

  return (
    <div role="alert" className="fixed inset-x-0 top-0 z-50 border-b border-amber-500/40 bg-zinc-950/95 p-4 backdrop-blur">
      <div className="mx-auto flex max-w-3xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-zinc-200">
          <strong>Hay datos guardados en este dispositivo de antes de las cuentas</strong> ({resumen.filas} registros).
          ¿Los traés a tu cuenta? Se mueven: dejan de estar sueltos en el dispositivo.
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={traer} disabled={trabajando} className={btnCls}>
            {trabajando && <Loader2 size={16} className="animate-spin" />}
            Traer a mi cuenta
          </button>
          <button type="button" onClick={noTraer} disabled={trabajando} className={btnGhostCls}>
            No traer
          </button>
        </div>
      </div>
    </div>
  );
}
