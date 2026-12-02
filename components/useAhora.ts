"use client";

import { useEffect, useState } from "react";
import { msHastaProximoCambio } from "@/lib/habitos";

/**
 * La hora actual, que se actualiza sola justo cuando puede cambiar algo en el
 * tracker de hábitos (las 23:58 y la medianoche). Es un único temporizador
 * reprogramado, no un intervalo. Como los navegadores frenan los timers de una
 * pestaña en segundo plano o de una PWA suspendida, también se refresca al
 * volver a la pantalla (foco / visibilidad).
 */
export function useAhora(): Date {
  const [ahora, setAhora] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const programar = () => {
      if (timer) clearTimeout(timer);
      // +50 ms para caer del lado de adentro del minuto (no 23:57:59.99).
      timer = setTimeout(refrescar, msHastaProximoCambio(new Date()) + 50);
    };

    function refrescar() {
      setAhora(new Date());
      programar();
    }

    const alVolver = () => {
      if (document.visibilityState === "visible") refrescar();
    };

    programar();
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", refrescar);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", refrescar);
    };
  }, []);

  return ahora;
}
