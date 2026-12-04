import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import type { Moneda } from "./db";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatMoneda(monto: number, moneda: Moneda) {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: moneda,
    minimumFractionDigits: 2,
  }).format(monto ?? 0);
}

/** Como formatMoneda pero sin decimales, para montos grandes en tableros. */
export function formatMonedaCompact(monto: number, moneda: Moneda) {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: moneda,
    maximumFractionDigits: 0,
  }).format(monto ?? 0);
}

/**
 * Monto abreviado para celdas chicas: 850, 48,5k, 960k, 1,24M. Los negativos
 * llevan "−". Redondea al tamaño visible, así que 999.500 es "1M", no "1000k".
 */
export function abreviarMonto(monto: number): string {
  if (!Number.isFinite(monto)) return "0";
  const signo = monto < 0 ? "−" : "";
  const abs = Math.abs(monto);
  const fmt = (v: number, max: number) =>
    new Intl.NumberFormat("es-AR", { maximumFractionDigits: max }).format(v);

  const entero = Math.round(abs);
  if (entero < 1000) return `${signo}${entero}`;

  if (abs < 1_000_000) {
    const decimales = abs >= 100_000 ? 0 : 1;
    const factor = 10 ** decimales;
    const miles = Math.round((abs / 1000) * factor) / factor;
    if (miles < 1000) return `${signo}${fmt(miles, decimales)}k`;
  }
  const millones = Math.round((abs / 1_000_000) * 100) / 100;
  return `${signo}${fmt(millones, 2)}M`;
}

/** "+12,3%" / "−4,0%" con signo explícito. */
export function formatPct(valor: number, decimals = 1) {
  const n = Number.isFinite(valor) ? valor : 0;
  const signo = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${signo}${Math.abs(n).toFixed(decimals)}%`;
}

export function formatFecha(fecha: string | Date) {
  const d = typeof fecha === "string" ? new Date(fecha) : fecha;
  if (Number.isNaN(d.getTime())) return "—";
  return format(d, "dd MMM yyyy · HH:mm", { locale: es });
}

export function periodoActual(fecha = new Date()) {
  return format(fecha, "yyyy-MM");
}
