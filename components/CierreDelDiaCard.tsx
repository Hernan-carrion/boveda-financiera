"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { toast } from "sonner";
import { bovedaDB } from "@/lib/db";
import { cierreDelDia } from "@/lib/cierreDia";
import { marcarPrevisionCumplida } from "@/lib/previsionesActions";
import type { Ocurrencia } from "@/lib/previsiones";
import { cn, formatMonedaCompact } from "@/lib/utils";
import { Card, SectionTitle, inlineLinkCls } from "@/components/ui";
import FilaOcurrencia from "@/components/FilaOcurrencia";
import { useDatosCalendario } from "@/components/useDatosCalendario";

/**
 * "Hoy": cierre del día. Lo que cargaste hoy contra lo que el calendario
 * esperaba, y lo previsto que sigue sin cumplir (que el saldo estimado todavía
 * cuenta): tildá lo que ya pasó para que el saldo se mantenga al día.
 */
export default function CierreDelDiaCard() {
  const { datos } = useDatosCalendario();
  const transacciones = useLiveQuery(() => {
    const hoy = new Date();
    const desde = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()).toISOString();
    return bovedaDB.transacciones.filter((t) => t.fecha >= desde).toArray();
  }, []);

  const cierre = useMemo(
    () => (datos && transacciones ? cierreDelDia(datos, transacciones) : null),
    [datos, transacciones],
  );
  if (!cierre) return null;

  const cumplir = (o: Ocurrencia, cumplida: boolean) => {
    if (o.prevision?.id == null) return;
    void marcarPrevisionCumplida(o.prevision.id, cumplida).then(() =>
      toast.success(cumplida ? "Previsión cumplida" : "Previsión pendiente otra vez"),
    );
  };

  const sinCargar = cierre.cantidadMovimientos === 0;
  const resto = cierre.previstoGastos - cierre.gastos;
  return (
    <section>
      <SectionTitle>Cierre del día</SectionTitle>
      <Card className="flex flex-col gap-3">
        <div className="grid grid-cols-3 gap-3 text-center">
          <Dato titulo="Gastaste" valor={cierre.gastos} clase="text-red-400" />
          <Dato titulo="Cobraste" valor={cierre.ingresos} clase="text-emerald-400" />
          <Dato titulo="Previsto gastar" valor={cierre.previstoGastos} clase="text-zinc-200" />
        </div>
        <p className="text-xs text-subtle">
          {sinCargar ? (
            <>
              Todavía no cargaste nada hoy. Si gastaste o cobraste algo, anotalo en el{" "}
              <Link href="/" className={inlineLinkCls}>
                dashboard
              </Link>{" "}
              para que el saldo real no se desfase.
            </>
          ) : cierre.previstoGastos > 0 ? (
            <>
              {resto >= 0
                ? `Gastaste ${formatMonedaCompact(resto, "ARS")} menos de lo previsto para hoy.`
                : `Gastaste ${formatMonedaCompact(-resto, "ARS")} más de lo previsto para hoy.`}
            </>
          ) : (
            "Hoy no había gastos previstos."
          )}
        </p>
        {cierre.pendientes.length > 0 && (
          <div>
            <p className={cn("mb-2 text-xs font-medium uppercase tracking-wide text-subtle")}>
              Previsto sin cumplir ({cierre.pendientes.length})
            </p>
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
              {cierre.pendientes.map((o) => (
                <FilaOcurrencia key={o.clave} o={o} mostrarFecha onAbrir={() => undefined} onCumplida={cumplir} />
              ))}
            </ul>
          </div>
        )}
      </Card>
    </section>
  );
}

function Dato({ titulo, valor, clase }: { titulo: string; valor: number; clase: string }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-subtle">{titulo}</p>
      <p className={cn("mt-0.5 text-lg font-semibold tabular-nums", clase)}>{formatMonedaCompact(valor, "ARS")}</p>
    </div>
  );
}
