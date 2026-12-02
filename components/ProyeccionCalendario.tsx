"use client";

import type { Moneda } from "@/lib/db";
import type { ProyeccionSaldo, RealDelMes, TotalesPrevision } from "@/lib/previsiones";
import { cn, formatMonedaCompact } from "@/lib/utils";
import { Card } from "@/components/ui";

const MONEDAS: Moneda[] = ["ARS", "USD"];

/** "Saldo estimado a fin de mes": cuánto tendrías en las cuentas si se cumple todo lo que falta. */
export function SaldoEstimado({
  proyeccion,
  etiquetaMes,
}: {
  proyeccion: Partial<Record<Moneda, ProyeccionSaldo>>;
  etiquetaMes: string;
}) {
  const monedas = MONEDAS.filter((m) => {
    const p = proyeccion[m];
    return p && (p.saldoActual !== 0 || p.ingresos !== 0 || p.gastos !== 0 || p.ahorros !== 0);
  });
  if (monedas.length === 0) return null;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {monedas.map((m) => {
        const p = proyeccion[m]!;
        return (
          <Card key={m} className="p-4">
            <p className="text-xs uppercase tracking-wide text-subtle">
              Saldo estimado a fin de {etiquetaMes} · {m}
            </p>
            <p
              className={cn(
                "mt-1 text-2xl font-semibold tabular-nums",
                p.saldoEstimado < 0 ? "text-red-400" : "text-zinc-50",
              )}
            >
              {formatMonedaCompact(p.saldoEstimado, m)}
            </p>
            <p className="mt-1 text-xs text-subtle">
              Hoy tenés {formatMonedaCompact(p.saldoActual, m)}; todavía te faltan{" "}
              <span className="text-emerald-400">entrar {formatMonedaCompact(p.ingresos, m)}</span> y{" "}
              <span className="text-red-400">salir {formatMonedaCompact(p.gastos, m)}</span>.
            </p>
            {p.ahorros > 0 && (
              <p className="mt-1 text-xs text-subtle">
                Si apartás los {formatMonedaCompact(p.ahorros, m)} de ahorro previstos, te quedan{" "}
                <span className={p.disponible < 0 ? "text-red-400" : "text-sky-400"}>
                  {formatMonedaCompact(p.disponible, m)}
                </span>{" "}
                para gastar.
              </p>
            )}
          </Card>
        );
      })}
    </div>
  );
}

/** Lo previsto contra lo que realmente pasó en el mes (movimientos cargados). */
export function PrevistoVsReal({
  previsto,
  real,
}: {
  previsto: Partial<Record<Moneda, TotalesPrevision>>;
  real: Partial<Record<Moneda, RealDelMes>>;
}) {
  const monedas = MONEDAS.filter((m) => previsto[m] || real[m]);
  if (monedas.length === 0) return null;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <p className="text-xs text-subtle sm:col-span-2">
        Lo que ya cargaste como movimiento, contra lo previsto para el mes entero.
      </p>
      {monedas.map((m) => {
        const filas = [
          { nombre: "Ingresos", previsto: previsto[m]?.ingresos ?? 0, real: real[m]?.ingresos ?? 0, masEsMejor: true },
          { nombre: "Gastos", previsto: previsto[m]?.gastos ?? 0, real: real[m]?.gastos ?? 0, masEsMejor: false },
        ];
        return (
          <Card key={m} className="p-4">
            <p className="mb-2 text-xs uppercase tracking-wide text-subtle">Previsto vs. real · {m}</p>
            <dl className="flex flex-col gap-2 text-sm">
              {filas.map((f) => {
                const dif = f.real - f.previsto;
                const bien = f.masEsMejor ? dif >= 0 : dif <= 0;
                return (
                  <div key={f.nombre} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <dt className="text-zinc-300">{f.nombre}</dt>
                    <dd className="tabular-nums text-zinc-400">
                      {formatMonedaCompact(f.real, m)} de {formatMonedaCompact(f.previsto, m)}
                      {dif !== 0 && (
                        <span className={cn("ml-2 font-medium", bien ? "text-emerald-400" : "text-red-400")}>
                          {dif > 0 ? "+" : "−"}
                          {formatMonedaCompact(Math.abs(dif), m)}
                        </span>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </Card>
        );
      })}
    </div>
  );
}
