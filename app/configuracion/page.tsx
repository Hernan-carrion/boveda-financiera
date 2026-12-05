"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import {
  Download,
  Upload,
  Plus,
  RefreshCw,
  Trash2,
  Cloud,
  Loader2,
  Bell,
  BellOff,
} from "lucide-react";
import { bovedaDB, type Moneda, type TipoCuenta } from "@/lib/db";
import { reiniciarMovimientos } from "@/lib/actions";
import { ajustarSaldoCuenta, ajustesDelMes } from "@/lib/arqueo";
import { periodoActual } from "@/lib/utils";
import { toast } from "sonner";
import { exportarJSON, importarJSON } from "@/lib/backup";
import {
  actualizarCotizacionAuto,
  getCotizacionActualizada,
  getCotizacionAuto,
  setCotizacionAuto,
} from "@/lib/cotizacionAuto";
import { pushToCloud, pullFromCloud } from "@/lib/syncService";
import { supabaseEnabled } from "@/lib/supabase";
import CuentaNube from "@/components/CuentaNube";
import SeguridadSection from "@/components/SeguridadSection";
import Interruptor from "@/components/Interruptor";
import { CLAVE_PUSH_ALERTA_SALDO, CLAVE_PUSH_CIERRE_DIA } from "@/lib/clavesConfig";
import { fijarSaldoSueldo, getSueldoDiarioConfig, setArrastreSueldo } from "@/lib/sueldoDiario";
import ImportarExtracto from "@/components/ImportarExtracto";
import { activarPush, desactivarPush, estadoPush, pushSupported, type EstadoPush } from "@/lib/push";
import {
  getConfig,
  setConfig,
  getCotizacionUSD,
  setCotizacionUSD,
  getMontoSueldo,
  setMontoSueldo,
  getTarifasTurno,
  setTarifaMedioTurno,
  setTarifaTurnoCompleto,
} from "@/lib/config";
import { formatMoneda } from "@/lib/utils";
import { Card, SectionTitle, Field, inputCls, btnCls, btnGhostCls, PageHeader, inlineLinkCls } from "@/components/ui";

export default function ConfiguracionPage() {
  const cuentas = useLiveQuery(() => bovedaDB.cuentas.orderBy("nombre").toArray(), []);
  const movimientos = useLiveQuery(() => bovedaDB.transacciones.toArray(), []);
  const ajustes = ajustesDelMes(movimientos ?? [], periodoActual());
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function handleExport() {
    const backup = await exportarJSON();
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `boveda-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setMsg("Backup exportado ✓");
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const texto = await file.text();
      const backup: unknown = JSON.parse(texto);
      await importarJSON(backup);
      setMsg("Backup importado ✓ — recargando…");
      setTimeout(() => window.location.reload(), 800);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "No se pudo importar el archivo.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function reiniciar() {
    if (!window.confirm("Esto borra TODOS los datos locales. ¿Continuar?")) return;
    await bovedaDB.delete();
    window.location.reload();
  }

  async function handleReiniciarMovimientos() {
    if (
      !window.confirm(
        "Esto borra todos los movimientos (el historial de transacciones). Los saldos de las cuentas NO se tocan, quedan como están ahora. Si tenés sync con la nube activado, se propaga a tus otros dispositivos. ¿Continuar?",
      )
    ) {
      return;
    }
    await reiniciarMovimientos();
    setMsg("Movimientos reiniciados ✓ — los saldos quedaron sin tocar.");
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        href="/configuracion"
        description="Cotización, sueldo, tarifas, cuentas y respaldo de tus datos."
      />
      <CotizacionSection />
      <SueldoSection />
      <TarifasTurnoSection />

      <section>
        <SectionTitle>Backup local</SectionTitle>
        <Card className="flex flex-col gap-3">
          <p className="text-sm text-zinc-400">
            Todo vive en este dispositivo (IndexedDB). Exportá un JSON para
            respaldar o mover tus datos; al importar se <strong>sobrescribe</strong>{" "}
            lo actual de cada tabla que traiga el archivo (si la sincronización
            está activada, lo más nuevo de la nube vuelve a bajarse solo).
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={handleExport} className={btnCls}>
              <Download size={16} />
              Exportar JSON
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              className={btnGhostCls}
            >
              <Upload size={16} />
              Importar JSON
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleImport}
            />
            <button onClick={reiniciar} className={btnGhostCls}>
              <RefreshCw size={16} />
              Reiniciar datos
            </button>
            <button onClick={handleReiniciarMovimientos} className={btnGhostCls}>
              <Trash2 size={16} />
              Reiniciar movimientos
            </button>
          </div>
          <p className="text-xs text-subtle">
            &quot;Reiniciar movimientos&quot; borra solo el historial de
            transacciones — cuentas, tarjetas, saldos y todo lo demás quedan
            igual.
          </p>
          {msg && <p className="text-xs text-zinc-400">{msg}</p>}
        </Card>
      </section>

      <SeguridadSection />
      <ImportarExtracto />

      <CloudSyncSection />

      <PushNotificacionesSection />

      <section>
        <SectionTitle>Cuentas</SectionTitle>
        <p className="mb-3 text-xs text-subtle">
          Si el saldo real no coincide con el de la app, ponelo acá: la diferencia queda anotada como
          un movimiento de hoy (gasto o ingreso sin registrar) y los días anteriores no se tocan.
        </p>
        {ajustes.cantidad > 0 && (
          <p className="mb-3 text-xs text-zinc-400">
            Este mes ajustaste {ajustes.cantidad} {ajustes.cantidad === 1 ? "vez" : "veces"}:{" "}
            {formatMoneda(ajustes.gastosSinRegistrar, "ARS")} de gastos y{" "}
            {formatMoneda(ajustes.ingresosSinRegistrar, "ARS")} de ingresos sin registrar.
          </p>
        )}
        <div className="flex flex-col gap-3">
          {(cuentas ?? []).map((c) => (
            <AjusteSaldoRow
              key={c.id}
              cuenta={c}
            />
          ))}
        </div>
      </section>

      <section>
        <SectionTitle>Nueva cuenta</SectionTitle>
        <NuevaCuentaForm />
      </section>
    </div>
  );
}

function CotizacionSection() {
  const actual = useLiveQuery(() => getCotizacionUSD(), []);
  const auto = useLiveQuery(() => getCotizacionAuto(), []);
  const ultima = useLiveQuery(() => getCotizacionActualizada(), []);
  const [valor, setValor] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [actualizando, setActualizando] = useState(false);

  const automatica = auto !== false && supabaseEnabled;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    try {
      await setCotizacionUSD(Number(valor));
      setMsg("Cotización actualizada ✓");
      setValor("");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Valor inválido.");
    }
  }

  async function actualizarAhora() {
    setActualizando(true);
    const r = await actualizarCotizacionAuto({ forzar: true });
    setActualizando(false);
    setMsg(
      r.estado === "actualizada"
        ? `Actualizada desde dolarsanjuan.com: ${formatMoneda(r.venta ?? 0, "ARS")} ✓`
        : (r.mensaje ?? "No se pudo actualizar; sigue la última cotización guardada."),
    );
  }

  return (
    <section>
      <SectionTitle>Cotización del dólar</SectionTitle>
      <Card className="flex flex-col gap-3">
        <p className="text-sm text-zinc-300">
          Cotización actual:{" "}
          <span className="font-semibold tabular-nums text-zinc-50">
            {actual != null ? formatMoneda(actual, "ARS") : "…"}
          </span>{" "}
          / USD
        </p>
        <Interruptor
          activo={auto !== false}
          onCambiar={(v) => void setCotizacionAuto(v)}
          titulo="Actualizar sola desde dolarsanjuan.com (venta)"
          detalle={
            !supabaseEnabled
              ? "Necesita la nube configurada (Supabase) y la función cotizacion-dolar desplegada."
              : ultima
                ? `Última actualización: ${ultima.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}.`
                : "Todavía no se actualizó sola. Se actualiza al abrir la app."
          }
        />
        {automatica && (
          <button type="button" onClick={() => void actualizarAhora()} disabled={actualizando} className={`${btnGhostCls} self-start`}>
            {actualizando ? "Consultando…" : "Actualizar ahora"}
          </button>
        )}
        {!automatica && (
          <>
            <p className="text-sm text-zinc-400">
              Cargá vos el valor de ARS por 1 USD que quieras usar para consolidar patrimonio y metas de
              ahorro.
            </p>
            <form onSubmit={guardar} className="flex items-center gap-2">
              <input
                type="number"
                step="0.01"
                className={`${inputCls} w-48`}
                placeholder={actual ? String(actual) : "1000"}
                value={valor}
                onChange={(e) => setValor(e.target.value)}
              />
              <button type="submit" className={btnCls}>
                Guardar
              </button>
            </form>
          </>
        )}
        {msg && <p className="text-xs text-zinc-400">{msg}</p>}
      </Card>
    </section>
  );
}

function SueldoSection() {
  const actual = useLiveQuery(() => getMontoSueldo(), []);
  const [valor, setValor] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    try {
      await setMontoSueldo(Number(valor));
      setMsg("Monto de sueldo actualizado ✓");
      setValor("");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Valor inválido.");
    }
  }

  return (
    <section>
      <SectionTitle>Monto de sueldo</SectionTitle>
      <Card className="flex flex-col gap-3">
        <p className="text-sm text-zinc-400">
          Monto que aparece precargado en el botón &quot;Cobrar sueldo&quot;
          del dashboard. Siempre se acredita a Mercado Pago; si un mes cobrás
          distinto (adelanto, etc.), lo podés cambiar ahí mismo al momento de
          cobrar sin tocar esto.
        </p>
        {actual ? (
          <p className="text-sm text-zinc-300">
            Monto actual:{" "}
            <span className="font-semibold tabular-nums text-zinc-50">
              {formatMoneda(actual, "ARS")}
            </span>
          </p>
        ) : (
          <p className="text-xs text-amber-300">
            Todavía no configuraste un monto fijo.
          </p>
        )}
        <form onSubmit={guardar} className="flex items-center gap-2">
          <input
            type="number"
            min={0}
            step="0.01"
            className={`${inputCls} w-48`}
            placeholder={actual ? String(actual) : "0"}
            value={valor}
            onChange={(e) => setValor(e.target.value)}
          />
          <button type="submit" className={btnCls}>
            Guardar
          </button>
        </form>
        {msg && <p className="text-xs text-zinc-400">{msg}</p>}
      </Card>
    </section>
  );
}

/** Cuenta corriente del sueldo diario: lo cobrado de más o de menos pasa al día siguiente. */
function ArrastreSueldoSwitch() {
  const desde = useLiveQuery(async () => (await getSueldoDiarioConfig()).arrastreDesde ?? "", []);
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-2">
      <Interruptor
        activo={!!desde}
        disabled={desde === undefined}
        titulo="Llevar la cuenta del sueldo entre días"
        detalle={
          desde
            ? `Activo desde el ${desde}. Cobrás de más: se descuenta al día siguiente. Cobrás de menos: se suma.`
            : "Cada día son dos turnos. Si cobrás de más queda saldo en contra para el día siguiente; si cobrás de menos, lo que falta se acumula."
        }
        onCambiar={async (v) => {
          try {
            await setArrastreSueldo(v);
            setMsg(v ? "Listo: se cuenta desde hoy (lo cobrado hoy ya entra)." : "Arrastre apagado.");
          } catch (err) {
            setMsg(err instanceof Error ? err.message : "No se pudo cambiar.");
          }
        }}
      />
      <FijarSaldoSueldo />
      {msg && <p className="text-xs text-zinc-400">{msg}</p>}
    </div>
  );
}

/** Arrancar con un saldo que ya traés (ej: te deben $8.550): contando hoy como cobrado. */
function FijarSaldoSueldo() {
  const [valor, setValor] = useState("");
  const [sentido, setSentido] = useState<"favor" | "contra">("favor");
  const [msg, setMsg] = useState<string | null>(null);

  async function fijar(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(valor);
    if (!(n >= 0) || valor === "") {
      setMsg("Escribí el monto del saldo (0 o más).");
      return;
    }
    try {
      await fijarSaldoSueldo(sentido === "favor" ? n : -n);
      setMsg(`Saldo fijado: ${sentido === "favor" ? "a tu favor" : "en tu contra"} ${formatMoneda(n, "ARS")}, contando hoy.`);
      setValor("");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "No se pudo fijar el saldo.");
    }
  }

  return (
    <form onSubmit={fijar} className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <p className="text-xs text-zinc-400">
        ¿Ya venías con una diferencia? Fijá el saldo del sueldo <strong>contando hoy</strong> (lo de hoy se da por
        cobrado); desde ahí se sigue sumando y restando solo. Prende la cuenta si estaba apagada.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="number"
          min={0}
          step="0.01"
          className={`${inputCls} w-36`}
          placeholder="Ej: 8550"
          aria-label="Saldo del sueldo"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
        />
        <select
          className={inputCls + " w-44"}
          aria-label="Sentido del saldo"
          value={sentido}
          onChange={(e) => setSentido(e.target.value as "favor" | "contra")}
        >
          <option value="favor">A mi favor (me deben)</option>
          <option value="contra">En mi contra (cobré de más)</option>
        </select>
        <button type="submit" className={btnCls}>
          Fijar saldo
        </button>
      </div>
      {msg && <p className="text-xs text-zinc-400">{msg}</p>}
    </form>
  );
}

function TarifasTurnoSection() {
  const tarifas = useLiveQuery(() => getTarifasTurno(), []);
  const [medio, setMedio] = useState("");
  const [completo, setCompleto] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (medio) await setTarifaMedioTurno(Number(medio));
      if (completo) await setTarifaTurnoCompleto(Number(completo));
      setMsg("Tarifas actualizadas ✓");
      setMedio("");
      setCompleto("");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Valor inválido.");
    }
  }

  return (
    <section>
      <SectionTitle>Tarifas de la cuenta sueldo (por turno)</SectionTitle>
      <Card className="flex flex-col gap-3">
        <p className="text-sm text-zinc-400">
          Cuánto vale cada día trabajado según el turno. Se usan en{" "}
          <Link href="/sueldo" className={inlineLinkCls}>
            Cuenta sueldo
          </Link>{" "}
          para marcar días y para la estimación mensual — es sólo una
          referencia, no mueve plata de ninguna cuenta.
        </p>
        <div className="flex flex-wrap gap-6 text-sm text-zinc-300">
          <p>
            Medio turno actual:{" "}
            <span className="font-semibold tabular-nums text-zinc-50">
              {tarifas ? formatMoneda(tarifas.medio, "ARS") : "…"}
            </span>
          </p>
          <p>
            Turno completo actual:{" "}
            <span className="font-semibold tabular-nums text-zinc-50">
              {tarifas ? formatMoneda(tarifas.completo, "ARS") : "…"}
            </span>
          </p>
        </div>
        <ArrastreSueldoSwitch />
        <form onSubmit={guardar} className="grid gap-3 sm:grid-cols-3">
          <Field label="Medio turno">
            <input
              type="number"
              min={0}
              step="0.01"
              className={inputCls}
              placeholder={tarifas ? String(tarifas.medio) : "20000"}
              value={medio}
              onChange={(e) => setMedio(e.target.value)}
            />
          </Field>
          <Field label="Turno completo">
            <input
              type="number"
              min={0}
              step="0.01"
              className={inputCls}
              placeholder={tarifas ? String(tarifas.completo) : "40000"}
              value={completo}
              onChange={(e) => setCompleto(e.target.value)}
            />
          </Field>
          <div className="flex items-end">
            <button type="submit" className={btnCls}>
              Guardar
            </button>
          </div>
        </form>
        {msg && <p className="text-xs text-zinc-400">{msg}</p>}
      </Card>
    </section>
  );
}

function CloudSyncSection() {
  const [busy, setBusy] = useState<null | "push" | "pull">(null);
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(kind: "push" | "pull") {
    setBusy(kind);
    setRes(null);
    // La descarga manual reemplaza lo local por lo de la nube; la subida sólo
    // sube lo que es más nuevo que la nube (nunca pisa datos más nuevos).
    const r =
      kind === "push" ? await pushToCloud() : await pullFromCloud({ forzar: true });
    setRes({
      ok: r.ok,
      text: r.detail ? `${r.message} — ${r.detail}` : r.message,
    });
    setBusy(null);
    if (r.ok && kind === "pull") {
      setTimeout(() => window.location.reload(), 1000);
    }
  }

  return (
    <section>
      <SectionTitle>Sincronización en la Nube (Supabase)</SectionTitle>
      <Card className="flex flex-col gap-3">
        {supabaseEnabled && <CuentaNube />}
        {!supabaseEnabled && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-300">
            Supabase no está configurado. Agregá{" "}
            <code>NEXT_PUBLIC_SUPABASE_URL</code> y{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> en <code>.env.local</code>{" "}
            y volvé a compilar.
          </p>
        )}
        {supabaseEnabled && (
          <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-xs text-emerald-300">
            Sincronización automática activada: cada cambio que cargás acá se
            sube solo a los pocos segundos, y lo que subas desde otro
            dispositivo baja solo en tiempo real. Los botones de abajo son
            para forzarlo a mano si hace falta.
          </p>
        )}
        <p className="text-sm text-zinc-400">
          <strong>Subir</strong> manda a la nube lo que cambiaste acá y es más
          nuevo que lo que ya tiene (nunca pisa datos más nuevos de otro
          dispositivo). <strong>Descargar</strong> reemplaza lo de este
          dispositivo por la versión de la nube.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => run("push")}
            disabled={!supabaseEnabled || busy !== null}
            className={btnCls}
          >
            {busy === "push" ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Cloud size={16} />
            )}
            Forzar subida ahora (Push)
          </button>
          <button
            type="button"
            onClick={() => run("pull")}
            disabled={!supabaseEnabled || busy !== null}
            className={btnGhostCls}
          >
            {busy === "pull" ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Cloud size={16} />
            )}
            Forzar descarga ahora (Pull)
          </button>
        </div>
        {res && (
          <p
            className={
              res.ok ? "text-xs text-emerald-400" : "text-xs text-red-400"
            }
          >
            {res.ok ? "✓ " : "✕ "}
            {res.text}
          </p>
        )}
        <p className="text-[11px] text-slate-500">
          Versión de la app: {process.env.NEXT_PUBLIC_BUILD_ID || "desarrollo"}
        </p>
      </Card>
    </section>
  );
}

const sinSuscripcion = () => () => {};

function PushNotificacionesSection() {
  // pushSupported mira `window`: en el prerender da false y en el cliente
  // true. Leerlo así evita el mismatch de hidratación.
  const soportado = useSyncExternalStore(sinSuscripcion, () => pushSupported, () => false);
  const [estado, setEstado] = useState<EstadoPush | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    estadoPush().then(setEstado);
  }, []);

  async function activar() {
    setBusy(true);
    setMsg(null);
    const r = await activarPush();
    setMsg(r.mensaje);
    setEstado(await estadoPush());
    setBusy(false);
  }

  async function desactivar() {
    setBusy(true);
    setMsg(null);
    await desactivarPush();
    setEstado(await estadoPush());
    setBusy(false);
  }

  return (
    <section>
      <SectionTitle>Notificaciones push</SectionTitle>
      <Card className="flex flex-col gap-3">
        <p className="text-sm text-zinc-400">
          Recibí un aviso en el celu/compu el mismo día de cada recordatorio a
          las 8hs (o con los días de antelación que configures en cada uno),
          aunque la app esté cerrada.
        </p>
        {!soportado && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-300">
            Este navegador no soporta notificaciones push, o falta configurar{" "}
            <code>NEXT_PUBLIC_VAPID_PUBLIC_KEY</code>.
          </p>
        )}
        {soportado && estado === "denegado" && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-300">
            Bloqueaste las notificaciones para este sitio. Habilitalas en los
            permisos del navegador para poder activarlas acá.
          </p>
        )}
        {soportado && estado === "activo" && (
          <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-xs text-emerald-300">
            Notificaciones activadas en este dispositivo.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {estado === "activo" ? (
            <button
              type="button"
              onClick={desactivar}
              disabled={busy}
              className={btnGhostCls}
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <BellOff size={16} />}
              Desactivar en este dispositivo
            </button>
          ) : (
            <button
              type="button"
              onClick={activar}
              disabled={busy || !soportado || estado === "denegado"}
              className={btnCls}
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Bell size={16} />}
              Activar notificaciones
            </button>
          )}
        </div>
        <AvisosPush />
        {msg && <p className="text-xs text-zinc-400">{msg}</p>}
      </Card>
    </section>
  );
}

/** Qué avisos manda el servidor (se guardan en `configuracion`, que se sincroniza; por defecto prendidos). */
function AvisosPush() {
  const alerta = useLiveQuery(async () => (await getConfig(CLAVE_PUSH_ALERTA_SALDO)) !== "0", []);
  const cierre = useLiveQuery(async () => (await getConfig(CLAVE_PUSH_CIERRE_DIA)) !== "0", []);
  return (
    <div className="flex flex-col gap-2">
      <Interruptor
        activo={alerta ?? true}
        disabled={alerta === undefined}
        titulo="Aviso de saldo en riesgo (8:00)"
        detalle="Si el saldo estimado del mes llega a negativo, te avisa cuándo y cuánto podés gastar por día."
        onCambiar={(v) => setConfig(CLAVE_PUSH_ALERTA_SALDO, v ? "1" : "0")}
      />
      <Interruptor
        activo={cierre ?? true}
        disabled={cierre === undefined}
        titulo="Cierre del día (21:00)"
        detalle="Lo que gastaste hoy y lo previsto que quedó sin cumplir, para dejar el saldo real al día."
        onCambiar={(v) => setConfig(CLAVE_PUSH_CIERRE_DIA, v ? "1" : "0")}
      />
    </div>
  );
}

function AjusteSaldoRow({
  cuenta,
}: {
  cuenta: { id?: number; nombre: string; moneda: Moneda; saldo: number };
}) {
  const [valor, setValor] = useState(String(cuenta.saldo));

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (cuenta.id == null) return;
    try {
      const r = await ajustarSaldoCuenta(cuenta.id, Number(valor));
      if (r.diferencia === 0) toast.info("El saldo ya coincidía: no hizo falta ajustar nada.");
      else if (r.diferencia < 0)
        toast.success(`Ajustado. Faltaba registrar ${formatMoneda(-r.diferencia, r.moneda)} de gastos.`);
      else toast.success(`Ajustado. Faltaba registrar ${formatMoneda(r.diferencia, r.moneda)} de ingresos.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo ajustar el saldo.");
    }
  }

  return (
    <Card className="flex flex-wrap items-center gap-3">
      <div className="min-w-40">
        <p className="text-sm font-medium text-zinc-200">{cuenta.nombre}</p>
        <p className="text-xs text-subtle">
          Actual: {formatMoneda(cuenta.saldo, cuenta.moneda)}
        </p>
      </div>
      <form onSubmit={guardar} className="ml-auto flex items-center gap-2">
        <input
          type="number"
          className={`${inputCls} w-40`}
          value={valor}
          onChange={(e) => setValor(e.target.value)}
        />
        <button type="submit" className={btnGhostCls}>
          Ajustar saldo
        </button>
      </form>
    </Card>
  );
}

function NuevaCuentaForm() {
  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState<TipoCuenta>("efectivo");
  const [moneda, setMoneda] = useState<Moneda>("ARS");
  const [saldo, setSaldo] = useState("0");
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!nombre.trim()) {
      setMsg("Poné un nombre.");
      return;
    }
    await bovedaDB.cuentas.add({
      nombre: nombre.trim(),
      tipo,
      moneda,
      saldo: Number(saldo) || 0,
    });
    setNombre("");
    setSaldo("0");
    setMsg("Cuenta creada ✓");
  }

  return (
    <Card>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Nombre">
          <input
            className={inputCls}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Caja de ahorro"
          />
        </Field>
        <Field label="Tipo">
          <select
            className={inputCls}
            value={tipo}
            onChange={(e) => setTipo(e.target.value as TipoCuenta)}
          >
            <option value="efectivo">Efectivo</option>
            <option value="digital">Digital</option>
            <option value="banco">Banco</option>
          </select>
        </Field>
        <Field label="Moneda">
          <select
            className={inputCls}
            value={moneda}
            onChange={(e) => setMoneda(e.target.value as Moneda)}
          >
            <option value="ARS">ARS</option>
            <option value="USD">USD</option>
          </select>
        </Field>
        <Field label="Saldo inicial">
          <input
            type="number"
            className={inputCls}
            value={saldo}
            onChange={(e) => setSaldo(e.target.value)}
          />
        </Field>
        <div className="flex items-end">
          <button type="submit" className={btnCls}>
            <Plus size={16} />
            Crear
          </button>
        </div>
      </form>
      {msg && <p className="mt-3 text-xs text-zinc-400">{msg}</p>}
    </Card>
  );
}
