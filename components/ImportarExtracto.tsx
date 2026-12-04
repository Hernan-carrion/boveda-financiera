"use client";

import { useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { FileUp } from "lucide-react";
import { toast } from "sonner";
import { bovedaDB } from "@/lib/db";
import { importarMovimientos, leerExtracto, type ResultadoLectura } from "@/lib/importarExtracto";
import { cn, formatMoneda, formatFecha } from "@/lib/utils";
import { btnCls, btnGhostCls, Card, Field, inputCls, SectionTitle } from "@/components/ui";

/**
 * Configuración: importar el extracto CSV de una cuenta (Mercado Pago, banco).
 * Muestra una vista previa, deja afuera los movimientos que ya están cargados y,
 * por defecto, no toca el saldo (se asume que ya refleja esos movimientos).
 */
export default function ImportarExtracto() {
  const cuentas = useLiveQuery(() => bovedaDB.cuentas.toArray(), []);
  const [cuentaId, setCuentaId] = useState<number | null>(null);
  const [lectura, setLectura] = useState<ResultadoLectura | null>(null);
  const [archivo, setArchivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ajustarSaldo, setAjustarSaldo] = useState(false);
  const [importando, setImportando] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const elegida = cuentas?.find((c) => c.id === (cuentaId ?? cuentas[0]?.id));

  async function leer(file: File, cuenta = elegida) {
    setError(null);
    setLectura(null);
    setArchivo(file.name);
    if (!cuenta?.id) return;
    const existentes = await bovedaDB.transacciones.where("cuenta_id").equals(cuenta.id).toArray();
    const r = leerExtracto(await file.text(), existentes);
    if (r.ok) setLectura(r.lectura);
    else setError(r.error);
  }

  const nuevas = lectura?.filas.filter((f) => !f.duplicado) ?? [];

  async function importar() {
    if (!elegida || nuevas.length === 0) return;
    setImportando(true);
    try {
      const n = await importarMovimientos(elegida, nuevas, { ajustarSaldo });
      toast.success(`Se importó ${n} ${n === 1 ? "movimiento" : "movimientos"} a ${elegida.nombre}`);
      setLectura(null);
      setArchivo("");
      if (fileRef.current) fileRef.current.value = "";
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo importar.");
    } finally {
      setImportando(false);
    }
  }

  return (
    <section>
      <SectionTitle>Importar extracto (CSV)</SectionTitle>
      <Card className="flex flex-col gap-3">
        <p className="text-sm text-zinc-400">
          Subí el CSV que descargás de Mercado Pago o de tu banco. Busca solo las columnas de fecha, descripción
          e importe y deja afuera lo que ya cargaste.
        </p>
        <Field label="Cuenta">
          <select
            className={inputCls}
            value={elegida?.id ?? ""}
            onChange={(e) => {
              setCuentaId(Number(e.target.value));
              setLectura(null);
            }}
          >
            {(cuentas ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre} ({c.moneda})
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-center gap-3">
          <button type="button" className={btnGhostCls} onClick={() => fileRef.current?.click()}>
            <FileUp size={16} />
            Elegir archivo
          </button>
          <span className="text-xs text-subtle">{archivo || "Ningún archivo"}</span>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && void leer(e.target.files[0])}
          />
        </div>
        {error && <p className="text-sm text-red-400">{error}</p>}
        {lectura && elegida && (
          <>
            <p className="text-sm text-zinc-300">
              {lectura.filas.length} {lectura.filas.length === 1 ? "movimiento leído" : "movimientos leídos"}: <b>{nuevas.length} {nuevas.length === 1 ? "nuevo" : "nuevos"}</b>
              {lectura.filas.length - nuevas.length > 0 && `, ${lectura.filas.length - nuevas.length} ya cargados (se saltean)`}
              {lectura.descartadas.length > 0 && `, ${lectura.descartadas.length} filas ilegibles`}.
            </p>
            <ul className="max-h-56 divide-y divide-line overflow-auto rounded-xl border border-line text-sm">
              {lectura.filas.slice(0, 50).map((f) => (
                <li key={f.linea} className={cn("flex items-center gap-3 px-3 py-2", f.duplicado && "opacity-40")}>
                  <span className="w-20 shrink-0 text-xs text-subtle">{formatFecha(f.fecha)}</span>
                  <span className="min-w-0 flex-1 truncate text-zinc-200">{f.descripcion}</span>
                  <span className={cn("tabular-nums", f.monto < 0 ? "text-red-400" : "text-emerald-400")}>
                    {formatMoneda(f.monto, elegida.moneda)}
                  </span>
                </li>
              ))}
            </ul>
            {lectura.filas.length > 50 && <p className="text-xs text-subtle">Se muestran los primeros 50.</p>}
            <label className="flex items-start gap-2 text-sm text-zinc-300">
              <input type="checkbox" checked={ajustarSaldo} onChange={(e) => setAjustarSaldo(e.target.checked)} className="mt-1 size-4" />
              <span>
                Sumar y restar estos movimientos al saldo de la cuenta
                <span className="block text-xs text-subtle">
                  Dejalo apagado si el saldo de la cuenta ya está al día (lo normal si lo ajustaste al saldo real).
                </span>
              </span>
            </label>
            <button type="button" className={`${btnCls} self-start`} disabled={importando || nuevas.length === 0} onClick={() => void importar()}>
              {importando ? "Importando…" : `Importar ${nuevas.length} ${nuevas.length === 1 ? "movimiento" : "movimientos"}`}
            </button>
          </>
        )}
      </Card>
    </section>
  );
}
