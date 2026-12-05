"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Banknote } from "lucide-react";
import { toast } from "sonner";
import { bovedaDB, type Moneda, type Prevision } from "@/lib/db";
import { FERIADOS } from "@/lib/feriados";
import { formatMonthLabel, monthKey } from "@/lib/historical";
import { mesVecino } from "@/lib/sueldo";
import { alternarDiaSinSueldo, getSueldoDiarioConfig, setSueldoDomingos } from "@/lib/sueldoDiario";
import {
  agruparPorDia,
  compararMes,
  diaConSueldoAutomatico,
  esOcurrenciaSueldo,
  fechaIso,
  ocurrenciasDelMes,
  proyectarSaldo,
  realDelMes,
  saldosDelCalendario,
  saldoSueldo,
  sueldoCobradoPorDia,
  resumenSueldos,
  sueldosPorDia,
  totalesDelMes,
  type DatosCalendario,
  type Ocurrencia,
} from "@/lib/previsiones";
import {
  alternarSueldoPrevisto,
  crearPrevision,
  marcarPrevisionCumplida,
} from "@/lib/previsionesActions";
import { cn, formatMoneda, formatMonedaCompact } from "@/lib/utils";
import { Card, EmptyState, LoadingState, MonthStepper, PageHeader, SectionTitle } from "@/components/ui";
import BarraSueldoCalendario from "@/components/BarraSueldoCalendario";
import CalendarioMes from "@/components/CalendarioMes";
import EditarPrevisionModal from "@/components/EditarPrevisionModal";
import FilaOcurrencia from "@/components/FilaOcurrencia";
import Interruptor from "@/components/Interruptor";
import PrevisionForm from "@/components/PrevisionForm";
import SugeridasArgentina from "@/components/SugeridasArgentina";
import { PrevistoVsReal, SaldoEstimado } from "@/components/ProyeccionCalendario";
import { SaldosCuentasCalendario } from "@/components/SaldosCuentasCalendario";

const MONEDAS: Moneda[] = ["ARS", "USD"];

const hoyIso = () => {
  const d = new Date();
  return fechaIso(d.getFullYear(), d.getMonth(), d.getDate());
};

/** "jueves 10 de diciembre" a partir de "yyyy-MM-dd". */
function tituloDia(fecha: string) {
  const [y, m, d] = fecha.split("-").map(Number);
  return format(new Date(y, m - 1, d), "EEEE d 'de' MMMM", { locale: es });
}

export default function CalendarioPage() {
  const [mes, setMes] = useState(() => monthKey());
  const [elegido, setElegido] = useState<string | null>(null);
  const [editando, setEditando] = useState<Prevision | null>(null);
  const [modoSueldo, setModoSueldo] = useState(false);
  const [montoSueldo, setMontoSueldo] = useState("");
  // Sueldo diario automático: monto por día, domingos y días sin sueldo. El monto
  // también es el valor por defecto al marcar un cobro a mano.
  const sueldoDiario = useLiveQuery(() => getSueldoDiarioConfig(), []);
  const montoPorDia = sueldoDiario?.monto ?? 0;

  const previsiones = useLiveQuery(() => bovedaDB.previsiones.toArray(), []);
  const suscripciones = useLiveQuery(() => bovedaDB.suscripciones.toArray(), []);
  const tarjetas = useLiveQuery(() => bovedaDB.tarjetas.toArray(), []);
  const deudas = useLiveQuery(() => bovedaDB.deudas_tarjetas.toArray(), []);
  const cuentas = useLiveQuery(() => bovedaDB.cuentas.toArray(), []);
  const transacciones = useLiveQuery(() => bovedaDB.transacciones.toArray(), []);

  const hoy = hoyIso();
  const cargando = previsiones === undefined || suscripciones === undefined;

  const datos = useMemo<DatosCalendario>(
    () => ({
      previsiones: previsiones ?? [],
      suscripciones: suscripciones ?? [],
      tarjetas: tarjetas ?? [],
      deudas: deudas ?? [],
      sueldoDiario,
      feriados: FERIADOS,
      sueldoCobradoPorDia: sueldoCobradoPorDia(transacciones ?? []),
    }),
    [previsiones, suscripciones, tarjetas, deudas, sueldoDiario, transacciones],
  );

  const ocurrencias = useMemo(() => ocurrenciasDelMes(datos, mes), [datos, mes]);
  const porDia = useMemo(() => agruparPorDia(ocurrencias), [ocurrencias]);
  const totales = useMemo(() => totalesDelMes(ocurrencias), [ocurrencias]);
  const sueldos = useMemo(() => sueldosPorDia(ocurrencias), [ocurrencias]);
  const resumenDeSueldos = useMemo(() => resumenSueldos(ocurrencias).ARS, [ocurrencias]);
  const proyeccion = useMemo(
    () => proyectarSaldo(datos, cuentas ?? [], mes),
    [datos, cuentas, mes],
  );
  const real = useMemo(() => realDelMes(transacciones ?? [], mes), [transacciones, mes]);
  const saldos = useMemo(
    () => saldosDelCalendario(datos, cuentas ?? [], transacciones ?? [], mes),
    [datos, cuentas, transacciones, mes],
  );

  const prefijo = `${mes.year}-${String(mes.month + 1).padStart(2, "0")}`;
  // Día mostrado: el elegido si pertenece al mes que se ve; si no, hoy (si cae acá) o el 1.
  const seleccionado =
    elegido && elegido.startsWith(prefijo) ? elegido : hoy.startsWith(prefijo) ? hoy : `${prefijo}-01`;
  const delDia = porDia.get(seleccionado) ?? [];

  const monedasConDatos = MONEDAS.filter((m) => totales[m]);
  const monedasAMostrar: Moneda[] = monedasConDatos.length > 0 ? monedasConDatos : ["ARS"];
  const mesYaEmpezo = compararMes(mes, monthKey()) <= 0;
  const etiquetaMes = formatMonthLabel(mes).toLowerCase();

  const abrir = (o: Ocurrencia) => {
    if (o.prevision) setEditando(o.prevision);
  };
  const cumplir = (o: Ocurrencia, cumplida: boolean) => {
    if (o.prevision?.id != null) void marcarPrevisionCumplida(o.prevision.id, cumplida, o.fecha.slice(0, 7));
  };

  // Monto con el que se marcan los cobros: el que se escribió en la barra o, si
  // no, lo que se cobra por día.
  const montoACobrar = montoSueldo !== "" ? Number(montoSueldo) : montoPorDia;

  // Interruptor del sueldo automático del día elegido: sólo si ese día lo prevé (de hoy
  // en adelante) y no hay un sueldo marcado a mano, que manda sobre el automático.
  const diaPrevistoAuto =
    !!sueldoDiario &&
    sueldoDiario.monto > 0 &&
    diaConSueldoAutomatico(seleccionado, sueldoDiario.domingos) &&
    !delDia.some(esOcurrenciaSueldo);
  const feriadoDelDia = FERIADOS[seleccionado];
  // Un feriado no suma sueldo salvo que se lo marque como trabajado; un día común suma salvo que se lo marque libre.
  const sueldoDelDiaActivo = feriadoDelDia
    ? (sueldoDiario?.feriadosTrabajados ?? []).includes(seleccionado)
    : !(sueldoDiario?.diasLibres ?? []).includes(seleccionado);

  async function alternarSueldoDelDia(fecha: string) {
    try {
      const r = await alternarDiaSinSueldo(fecha);
      toast.success(
        r === "sin_sueldo"
          ? `Sin sueldo el ${tituloDia(fecha)}`
          : `Sueldo previsto otra vez el ${tituloDia(fecha)}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo cambiar el día.");
    }
  }

  async function tocarDia(fecha: string) {
    setElegido(fecha);
    if (!modoSueldo) return;

    // Un sueldo que se repite cada mes ya cuenta ese día: no se duplica ni se quita desde acá.
    const repetido = (porDia.get(fecha) ?? []).find(
      (o) => esOcurrenciaSueldo(o) && o.prevision?.repetir !== "ninguna",
    );
    if (repetido) {
      toast.info("Ese día ya tiene un sueldo que se repite. Editalo desde la lista de abajo.");
      return;
    }

    try {
      const r = await alternarSueldoPrevisto(fecha, montoACobrar);
      toast.success(
        r === "agregado"
          ? `Sueldo previsto el ${tituloDia(fecha)}: ${formatMoneda(montoACobrar, "ARS")}`
          : `Sueldo del ${tituloDia(fecha)} quitado`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo marcar el sueldo.");
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        href="/calendario"
        description="Anotá lo que esperás: gastos, ahorros e ingresos futuros."
        actions={
          <MonthStepper
            label={formatMonthLabel(mes)}
            onPrev={() => setMes((m) => mesVecino(m, -1))}
            onNext={() => setMes((m) => mesVecino(m, 1))}
          />
        }
      />

      <section>
        <SectionTitle>Calendario</SectionTitle>
        <BarraSueldoCalendario
          activo={modoSueldo}
          onAlternar={() => setModoSueldo((v) => !v)}
          monto={montoSueldo}
          onMonto={setMontoSueldo}
          montoConfigurado={montoPorDia}
          domingos={sueldoDiario?.domingos ?? true}
          onDomingos={(incluir) => {
            void setSueldoDomingos(incluir).then(() =>
              toast.success(incluir ? "Los domingos suman sueldo" : "Los domingos ya no suman sueldo"),
            );
          }}
          resumen={resumenDeSueldos}
          saldoEstimado={proyeccion.ARS?.saldoEstimado}
          saldoSueldo={
            sueldoDiario?.arrastreDesde
              ? saldoSueldo(sueldoDiario, new Date(), datos.sueldoCobradoPorDia ?? {})
              : undefined
          }
          etiquetaMes={etiquetaMes}
        />
        <Card className="p-3 sm:p-5">
          <CalendarioMes
            mes={mes}
            porDia={porDia}
            seleccionado={seleccionado}
            hoy={hoy}
            onSeleccionar={(fecha) => void tocarDia(fecha)}
            sueldos={sueldos}
            modoSueldo={modoSueldo}
            saldos={saldos}
          />
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-subtle">
            <span className="flex items-center gap-1.5"><Banknote size={12} className="text-emerald-400" aria-hidden />Sueldo</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-emerald-400" />Ingreso</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-red-400" />Gasto</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-sky-400" />Ahorro</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-violet-400" />Nota</span>
            <span>Número chico: saldo del día (fijo = real, cursiva = estimado)</span>
          </p>
        </Card>
      </section>

      <section>
        <p className="mb-4 text-sm text-muted">
          Son sólo previsiones: no mueven plata ni tocan tus saldos hasta que las registrás como
          movimiento. Las suscripciones activas y los resúmenes de tarjeta aparecen solos como gastos.
        </p>
        <SaldosCuentasCalendario cuentas={cuentas ?? []} estimadoHoy={saldos.get(hoy)?.saldo} />
        <SaldoEstimado proyeccion={proyeccion} etiquetaMes={etiquetaMes} />
        <div className="mt-3">
          {monedasAMostrar.map((moneda) => {
            const t = totales[moneda] ?? { gastos: 0, ahorros: 0, ingresos: 0, libre: 0 };
            const tarjetas4 = [
              { titulo: "Ingresos previstos", valor: t.ingresos, clase: "text-emerald-400" },
              { titulo: "Gastos previstos", valor: t.gastos, clase: "text-red-400" },
              { titulo: "Ahorro previsto", valor: t.ahorros, clase: "text-sky-400" },
              { titulo: "Te queda libre", valor: t.libre, clase: t.libre < 0 ? "text-red-400" : "text-zinc-50" },
            ];
            return (
              <div key={moneda} className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {tarjetas4.map((c) => (
                  <Card key={c.titulo} className="p-4">
                    <p className="text-xs uppercase tracking-wide text-subtle">
                      {c.titulo} · {moneda}
                    </p>
                    <p className={cn("mt-1 text-xl font-semibold tabular-nums", c.clase)}>
                      {formatMonedaCompact(c.valor, moneda)}
                    </p>
                  </Card>
                ))}
              </div>
            );
          })}
        </div>
        {mesYaEmpezo && <PrevistoVsReal previsto={totales} real={real} />}
      </section>

      <section>
        <SectionTitle>{`Para el ${tituloDia(seleccionado)}`}</SectionTitle>
        {diaPrevistoAuto && (
          <Interruptor
            className="mb-3"
            activo={sueldoDelDiaActivo}
            onCambiar={() => void alternarSueldoDelDia(seleccionado)}
            titulo={`Sueldo previsto este día: ${formatMonedaCompact(montoPorDia, "ARS")}`}
            detalle={
              feriadoDelDia
                ? `${feriadoDelDia.nombre}: por defecto no suma sueldo. Prendelo si trabajás.`
                : "Apagalo si es un día que no trabajás."
            }
          />
        )}
        {cargando ? (
          <LoadingState rows={2} />
        ) : delDia.length === 0 ? (
          <EmptyState>Nada previsto para este día.</EmptyState>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {delDia.map((o) => (
              <FilaOcurrencia key={o.clave} o={o} onAbrir={abrir} onCumplida={cumplir} />
            ))}
          </ul>
        )}
      </section>

      <SugeridasArgentina previsiones={previsiones ?? []} />

      <section>
        <SectionTitle>Agregar una previsión</SectionTitle>
        <Card>
          <PrevisionForm
            key={seleccionado}
            fechaInicial={seleccionado}
            etiquetaBoton="Agregar"
            onGuardar={async (datos) => {
              await crearPrevision(datos);
            }}
          />
        </Card>
      </section>

      <section>
        <SectionTitle>{`Todo ${etiquetaMes} (${ocurrencias.length})`}</SectionTitle>
        {cargando ? (
          <LoadingState />
        ) : ocurrencias.length === 0 ? (
          <EmptyState>No hay nada previsto en este mes. Elegí un día y agregá lo que esperás.</EmptyState>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {ocurrencias.map((o) => (
              <FilaOcurrencia key={o.clave} o={o} mostrarFecha onAbrir={abrir} onCumplida={cumplir} />
            ))}
          </ul>
        )}
      </section>

      <EditarPrevisionModal prevision={editando} onClose={() => setEditando(null)} />
    </div>
  );
}
