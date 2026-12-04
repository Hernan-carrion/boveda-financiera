"use client";

import { useMemo } from "react";
import Link from "next/link";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { riesgoDelMes } from "@/lib/riesgo";
import { cn, formatMonedaCompact } from "@/lib/utils";
import { Card, SectionTitle, inlineLinkCls } from "@/components/ui";
import { useDatosCalendario } from "@/components/useDatosCalendario";

/** "2026-12-18" → "18/12" */
const diaMes = (fecha: string) => `${Number(fecha.slice(8, 10))}/${Number(fecha.slice(5, 7))}`;

/**
 * Dashboard: cuánto margen queda este mes según el calendario. Avisa el día en
 * que el saldo quedaría en rojo, muestra el punto más bajo y cuánto se puede
 * gastar por día de más sin pasarse.
 */
export default function ControlDelMes() {
  const { datos, cuentas } = useDatosCalendario();
  const riesgo = useMemo(
    () => (datos && cuentas ? riesgoDelMes(datos, cuentas) : null),
    [datos, cuentas],
  );
  if (!riesgo) return null;

  const enRojo = riesgo.primerDiaNegativo;
  const Icono = enRojo ? AlertTriangle : ShieldCheck;
  return (
    <section>
      <SectionTitle>Control del mes</SectionTitle>
      <Card className={cn("flex flex-col gap-2", enRojo && "border-red-500/40")}>
        <div className="flex items-start gap-3">
          <Icono size={18} className={cn("mt-0.5 shrink-0", enRojo ? "text-red-400" : "text-emerald-400")} />
          <div className="text-sm">
            {enRojo ? (
              <p className="font-medium text-red-300">
                El {diaMes(enRojo.fecha)} quedarías en {formatMonedaCompact(enRojo.saldo, "ARS")}. Cubrilo o
                mové algo antes de ese día.
              </p>
            ) : (
              <p className="font-medium text-zinc-100">
                Vas a llegar a fin de mes con {formatMonedaCompact(riesgo.saldoFinMes, "ARS")}.
              </p>
            )}
            <p className="mt-1 text-xs text-subtle">
              Tu punto más bajo es {formatMonedaCompact(riesgo.diaMasBajo.saldo, "ARS")} el{" "}
              {diaMes(riesgo.diaMasBajo.fecha)}.
              {riesgo.gastoDiarioSeguro > 0
                ? ` Podés gastar hasta ${formatMonedaCompact(riesgo.gastoDiarioSeguro, "ARS")} por día de más (${riesgo.diasRestantes} días) sin pasarte.`
                : " No hay margen para gastos extra: lo previsto ya usa todo."}
            </p>
          </div>
        </div>
        <Link href="/calendario" className={cn(inlineLinkCls, "self-end text-xs")}>
          Ver el calendario
        </Link>
      </Card>
    </section>
  );
}
