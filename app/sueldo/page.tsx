"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Wallet, Percent, Briefcase } from "lucide-react";
import { bovedaDB } from "@/lib/db";
import { CATEGORIA_COMISION, CATEGORIA_TRABAJO_INDEPENDIENTE } from "@/lib/categorizer";
import { getTarifasTurno } from "@/lib/config";
import { getSueldoDiarioConfig, inicioCobrosSueldo } from "@/lib/sueldoDiario";
import { saldoSueldo, sueldoCobradoPorDia } from "@/lib/previsiones";
import SaldoSueldo from "@/components/SaldoSueldo";
import { monthKey, formatMonthLabel } from "@/lib/historical";
import {
  diasDelMes,
  estimarSueldoMensual,
  mapaPorFecha,
  mesVecino,
  siguienteTurno,
  totalesDelMes,
} from "@/lib/sueldo";
import { marcarDiaTrabajado } from "@/lib/actions";
import { formatMoneda, formatPct, cn } from "@/lib/utils";
import { Card, SectionTitle, PageHeader, MonthStepper } from "@/components/ui";
import IngresoExtraButton from "@/components/IngresoExtraButton";

const NOMBRES_DIA = ["D", "L", "M", "M", "J", "V", "S"];

const colorCelda: Record<string, string> = {
  ninguno: "border-line bg-surface text-subtle hover:bg-zinc-800/60",
  medio: "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25",
  completo:
    "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25",
};

export default function SueldoPage() {
  const [mes, setMes] = useState(() => monthKey());

  const tarifas = useLiveQuery(() => getTarifasTurno(), []);
  const diasTrabajados = useLiveQuery(
    () => bovedaDB.dias_trabajados.toArray(),
    [],
  );
  // Calendario y dashboard usan lo mismo: la config del sueldo diario y lo cobrado de sueldo.
  const configSueldo = useLiveQuery(() => getSueldoDiarioConfig(), []);
  const saldo = useLiveQuery(async () => {
    const cfg = await getSueldoDiarioConfig();
    if (!cfg.arrastreDesde) return null;
    const hoy = new Date();
    const desde = inicioCobrosSueldo(cfg, hoy);
    const cobrados = sueldoCobradoPorDia(await bovedaDB.transacciones.filter((t) => t.fecha >= desde).toArray());
    return { saldo: saldoSueldo(cfg, hoy, cobrados), desde: cfg.arrastreDesde };
  }, []);
  const cuentaMercadoPago = useLiveQuery(
    () => bovedaDB.cuentas.where("nombre").equals("Mercado Pago").first(),
    [],
  );
  const movimientosExtra = useLiveQuery(
    () =>
      bovedaDB.transacciones
        .where("categoria")
        .anyOf([CATEGORIA_COMISION, CATEGORIA_TRABAJO_INDEPENDIENTE])
        .toArray(),
    [],
  );

  const prefijoMes = `${mes.year}-${String(mes.month + 1).padStart(2, "0")}`;
  const diasDelMesActual = (diasTrabajados ?? []).filter((d) =>
    d.fecha.startsWith(prefijoMes),
  );
  const extraDelMesActual = (movimientosExtra ?? []).filter(
    (t) => !t.eliminado && t.fecha.startsWith(prefijoMes),
  );
  const monedaMercadoPago = cuentaMercadoPago?.moneda ?? "ARS";
  const totalComisiones = extraDelMesActual
    .filter((t) => t.categoria === CATEGORIA_COMISION)
    .reduce((s, t) => s + t.monto, 0);
  const totalTrabajoIndependiente = extraDelMesActual
    .filter((t) => t.categoria === CATEGORIA_TRABAJO_INDEPENDIENTE)
    .reduce((s, t) => s + t.monto, 0);


  const estimacion = tarifas ? estimarSueldoMensual(mes, tarifas) : null;
  const totales = totalesDelMes(diasDelMesActual);
  const mapa = mapaPorFecha(diasDelMesActual);
  const celdas = diasDelMes(mes);
  const relleno = celdas.length > 0 ? celdas[0].diaSemana : 0;

  const totalCombinado = totales.total + totalComisiones + totalTrabajoIndependiente;
  const pctVsEstimado =
    estimacion && estimacion.totalTurnoCompleto > 0
      ? (totales.total / estimacion.totalTurnoCompleto) * 100
      : null;

  const libres = new Set(configSueldo?.diasLibres ?? []);
  const feriados = new Set(configSueldo?.feriados ?? []);
  const feriadosTrabajados = new Set(configSueldo?.feriadosTrabajados ?? []);
  const esLibre = (fecha: string) => libres.has(fecha) || (feriados.has(fecha) && !feriadosTrabajados.has(fecha));

  async function tocarDia(fecha: string) {
    const actual = mapa.get(fecha)?.turno ?? "ninguno";
    await marcarDiaTrabajado(fecha, siguienteTurno(actual));
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        href="/sueldo"
        description="Estimación de lo que entra por días trabajados y turnos."
        actions={
          <MonthStepper
            label={formatMonthLabel(mes)}
            onPrev={() => setMes((m) => mesVecino(m, -1))}
            onNext={() => setMes((m) => mesVecino(m, 1))}
          />
        }
      />
      <section>
        <p className="mb-4 text-sm text-muted">
          Es sólo una referencia de cuánto sueldo entra a Mercado Pago — no es
          una cuenta real, no mueve plata ni suma a tu patrimonio. Días
          laborales = lunes a sábado, sin descontar feriados.
        </p>

        {/* Estimación del mes */}
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <p className="text-xs uppercase tracking-wide text-subtle">
              Días laborales del mes
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-50">
              {estimacion ? estimacion.diasLaborales : "…"}
            </p>
          </Card>
          <Card>
            <p className="text-xs uppercase tracking-wide text-subtle">
              Estimado · todo medio turno
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-50">
              {estimacion ? formatMoneda(estimacion.totalMedioTurno, "ARS") : "…"}
            </p>
          </Card>
          <Card>
            <p className="text-xs uppercase tracking-wide text-subtle">
              Estimado · todo turno completo
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-50">
              {estimacion ? formatMoneda(estimacion.totalTurnoCompleto, "ARS") : "…"}
            </p>
          </Card>
        </div>
      </section>

      <section>
        <SectionTitle>Marcá los días trabajados</SectionTitle>
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded border border-line bg-surface" />
              Sin marcar (cuenta como día completo)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded border border-dashed border-zinc-600" />
              Libre / feriado (marcalo para que cuente)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded border border-amber-500/40 bg-amber-500/15" />
              Medio turno
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded border border-emerald-500/40 bg-emerald-500/15" />
              Turno completo
            </span>
            <span className="ml-auto text-subtle">Tocá un día para rotar</span>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-xs text-subtle">
            {NOMBRES_DIA.map((n, i) => (
              <div key={i} className="pb-1">
                {n}
              </div>
            ))}
            {Array.from({ length: relleno }).map((_, i) => (
              <div key={`relleno-${i}`} />
            ))}
            {celdas.map((c) => {
              const turno = mapa.get(c.fecha)?.turno ?? "ninguno";
              return (
                <button
                  key={c.fecha}
                  type="button"
                  onClick={() => tocarDia(c.fecha)}
                  disabled={!c.esLaboral}
                  className={cn(
                    "flex aspect-square flex-col items-center justify-center rounded-lg border text-sm font-medium tabular-nums transition-colors",
                    c.esLaboral
                      ? turno === "ninguno" && esLibre(c.fecha)
                        ? "border-dashed border-zinc-600 bg-transparent text-zinc-500 hover:bg-zinc-800/60"
                        : colorCelda[turno]
                      : "border-transparent bg-transparent text-zinc-700",
                  )}
                >
                  {c.numero}
                </button>
              );
            })}
          </div>
        </Card>
      </section>

      <section>
        <SectionTitle>Saldo del sueldo</SectionTitle>
        <Card className="flex flex-col gap-1">
          {saldo ? (
            <>
              <SaldoSueldo saldo={saldo.saldo} className="text-lg text-zinc-200" />
              <p className="text-xs text-subtle">
                Desde el {saldo.desde}: lo que correspondía cobrar (según los turnos que marcaste; un día sin marcar
                cuenta como completo, salvo libres y feriados) menos lo que cobraste con &quot;Cobrar sueldo&quot;. El
                mismo saldo se ve en el dashboard y en el calendario, y manda en lo que se prevé cobrar mañana.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">
              Para llevar la cuenta de lo cobrado de más o de menos, prendé &quot;Llevar la cuenta del sueldo entre
              días&quot; en Configuración.
            </p>
          )}
        </Card>
      </section>

      <section>
        <SectionTitle>Total real de este mes</SectionTitle>
        <Card className="flex flex-wrap items-center gap-4">
          <Wallet size={18} className="text-emerald-400" />
          <div>
            <p className="text-2xl font-semibold tabular-nums text-zinc-50">
              {formatMoneda(totales.total, "ARS")}
            </p>
            <p className="text-xs text-subtle">
              {totales.diasTrabajados} días marcados · {totales.diasMedioTurno} medio
              turno · {totales.diasTurnoCompleto} turno completo
              {pctVsEstimado != null && (
                <> · {formatPct(pctVsEstimado - 100)} vs. estimado a turno completo</>
              )}
            </p>
          </div>
        </Card>
      </section>

      <section>
        <SectionTitle>Otros ingresos</SectionTitle>
        <p className="mb-3 text-xs text-subtle">
          Comisiones y trabajos independientes — plata real que entra a
          Mercado Pago, además del sueldo. El monto se carga a mano cada vez
          porque varía.
        </p>
        <Card className="flex flex-col gap-3">
          <IngresoExtraButton
            categoria={CATEGORIA_COMISION}
            label="Cobrar comisión"
            Icon={Percent}
          />
          <IngresoExtraButton
            categoria={CATEGORIA_TRABAJO_INDEPENDIENTE}
            label="Cobrar trabajo independiente"
            Icon={Briefcase}
          />
        </Card>
      </section>

      <section>
        <SectionTitle>Resumen del mes</SectionTitle>
        <p className="mb-3 text-xs text-subtle">
          Todo lo que entró por tu trabajo este mes: el calendario de la
          cuenta sueldo (referencia) más las comisiones y trabajos
          independientes reales cobrados a Mercado Pago.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <p className="text-xs uppercase tracking-wide text-subtle">
              Sueldo (días marcados)
            </p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-zinc-50">
              {formatMoneda(totales.total, "ARS")}
            </p>
          </Card>
          <Card>
            <p className="text-xs uppercase tracking-wide text-subtle">
              Comisiones
            </p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-zinc-50">
              {formatMoneda(totalComisiones, monedaMercadoPago)}
            </p>
          </Card>
          <Card>
            <p className="text-xs uppercase tracking-wide text-subtle">
              Trabajo independiente
            </p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-zinc-50">
              {formatMoneda(totalTrabajoIndependiente, monedaMercadoPago)}
            </p>
          </Card>
        </div>
        <Card className="mt-3 flex flex-wrap items-center gap-4">
          <Wallet size={20} className="text-emerald-400" />
          <div>
            <p className="text-2xl font-semibold tabular-nums text-zinc-50">
              {formatMoneda(totalCombinado, "ARS")}
            </p>
            <p className="text-xs text-subtle">
              Total cobrado este mes
              {pctVsEstimado != null && (
                <> · {pctVsEstimado.toFixed(0)}% del estimado a turno completo</>
              )}
            </p>
          </div>
        </Card>
      </section>
    </div>
  );
}
