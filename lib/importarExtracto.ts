import { bovedaDB, type Cuenta, type Transaccion } from "./db";
import { procesarTextoGasto } from "./categorizer";

/**
 * Importar el extracto de una cuenta (CSV de Mercado Pago o del banco): lee
 * el archivo, detecta las columnas, arma los movimientos y marca los que ya
 * están cargados para no duplicarlos. Todo lo de acá es puro salvo
 * `importarMovimientos`, que escribe en IndexedDB.
 */

/** CSV → filas de celdas. Detecta `,` `;` o tab como separador y entiende las comillas. */
export function parsearCSV(texto: string): string[][] {
  const limpio = texto.replace(/^﻿/, "");
  const primera = limpio.split(/\r?\n/, 1)[0] ?? "";
  const separador = [";", "\t", ","]
    .map((s) => ({ s, n: primera.split(s).length }))
    .sort((a, b) => b.n - a.n)[0].s;

  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = "";
  let entreComillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (entreComillas) {
      if (c === '"' && limpio[i + 1] === '"') {
        celda += '"';
        i += 1;
      } else if (c === '"') entreComillas = false;
      else celda += c;
    } else if (c === '"') entreComillas = true;
    else if (c === separador) {
      fila.push(celda);
      celda = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && limpio[i + 1] === "\n") i += 1;
      fila.push(celda);
      celda = "";
      if (fila.some((x) => x.trim() !== "")) filas.push(fila.map((x) => x.trim()));
      fila = [];
    } else celda += c;
  }
  fila.push(celda);
  if (fila.some((x) => x.trim() !== "")) filas.push(fila.map((x) => x.trim()));
  return filas;
}

/** "$ 1.234,56", "-1234.56", "(1.234,56)", "1.234" → número, o null si no es un monto. */
export function parsearMonto(texto: string): number | null {
  let s = texto.trim();
  if (s === "") return null;
  let negativo = false;
  if (/^\(.*\)$/.test(s)) {
    negativo = true;
    s = s.slice(1, -1);
  }
  if (/-/.test(s) && /^[^\d]*-/.test(s)) negativo = true;
  s = s.replace(/[^\d.,]/g, "");
  if (!/\d/.test(s)) return null;

  const punto = s.lastIndexOf(".");
  const coma = s.lastIndexOf(",");
  let normal: string;
  if (punto >= 0 && coma >= 0) {
    // El último separador es el decimal.
    normal = punto > coma ? s.replace(/,/g, "") : s.replace(/\./g, "").replace(",", ".");
  } else if (coma >= 0) {
    normal = s.replace(/\./g, "").replace(",", ".");
  } else if (punto >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    normal = s.replace(/\./g, ""); // "1.234" y "1.234.567" son miles
  } else normal = s;
  const n = Number(normal);
  if (!Number.isFinite(n)) return null;
  return negativo ? -Math.abs(n) : n;
}

/** dd/mm/yyyy [hh:mm], dd-mm-yyyy o yyyy-mm-dd[Thh:mm] → ISO (sin hora = mediodía local, para que la zona horaria no mueva el día). */
export function parsearFecha(texto: string): string | null {
  const s = texto.trim();
  let y: number, m: number, d: number;
  let h = 12;
  let mi = 0;
  let r = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T]+(\d{1,2}):(\d{2}))?/.exec(s);
  if (r) {
    [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
    if (r[4] != null) [h, mi] = [Number(r[4]), Number(r[5])];
  } else {
    r = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]+(\d{1,2}):(\d{2}))?/.exec(s);
    if (!r) return null;
    [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
    if (r[4] != null) [h, mi] = [Number(r[4]), Number(r[5])];
  }
  const f = new Date(y, m - 1, d, h, mi);
  if (f.getFullYear() !== y || f.getMonth() !== m - 1 || f.getDate() !== d) return null;
  return f.toISOString();
}

export interface Columnas {
  fecha: number;
  descripcion: number;
  /** Monto con signo (negativo = gasto), o -1 si el extracto trae débito y crédito por separado. */
  monto: number;
  debito: number;
  credito: number;
}

const normalizar = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const buscar = (cabecera: string[], claves: RegExp): number =>
  cabecera.findIndex((c) => claves.test(normalizar(c)));

/** Detecta qué columna es cada cosa mirando la cabecera. Null si falta la fecha o el importe. */
export function detectarColumnas(cabecera: string[]): Columnas | null {
  const fecha = buscar(cabecera, /fecha|date/);
  const descripcion = buscar(cabecera, /descripcion|detalle|concepto|description|transaction type|referencia|movimiento|leyenda/);
  const debito = buscar(cabecera, /debito|egreso|salida|debit/);
  const credito = buscar(cabecera, /credito|ingreso|entrada|credit/);
  const monto = buscar(cabecera, /^(monto|importe|amount|transaction net amount|monto neto|valor)/);
  if (fecha < 0) return null;
  if (monto < 0 && debito < 0 && credito < 0) return null;
  return { fecha, descripcion, monto, debito, credito };
}

export interface FilaImportada {
  /** Número de fila del archivo (1 = la cabecera). */
  linea: number;
  fecha: string;
  descripcion: string;
  /** Con signo: negativo = gasto, positivo = ingreso. */
  monto: number;
  /** Ya hay un movimiento igual en la cuenta. */
  duplicado: boolean;
}

export interface ResultadoLectura {
  filas: FilaImportada[];
  /** Líneas que no se pudieron leer (fecha o monto inválidos). */
  descartadas: number[];
  columnas: Columnas;
}

export type LecturaExtracto = { ok: true; lectura: ResultadoLectura } | { ok: false; error: string };

/** Lee el CSV completo: columnas, filas válidas y duplicados contra `existentes` (de esa cuenta). */
export function leerExtracto(texto: string, existentes: Transaccion[] = []): LecturaExtracto {
  const celdas = parsearCSV(texto);
  if (celdas.length < 2) return { ok: false, error: "El archivo no tiene movimientos." };
  const columnas = detectarColumnas(celdas[0]);
  if (!columnas) {
    return { ok: false, error: "No encontré las columnas de fecha e importe en la primera fila del archivo." };
  }

  const filas: FilaImportada[] = [];
  const descartadas: number[] = [];
  celdas.slice(1).forEach((c, i) => {
    const linea = i + 2;
    const fecha = parsearFecha(c[columnas.fecha] ?? "");
    let monto: number | null = null;
    if (columnas.monto >= 0) monto = parsearMonto(c[columnas.monto] ?? "");
    else {
      const d = parsearMonto(c[columnas.debito] ?? "");
      const cr = parsearMonto(c[columnas.credito] ?? "");
      if (d || cr) monto = (cr ?? 0) - Math.abs(d ?? 0);
    }
    if (!fecha || monto == null || monto === 0) {
      descartadas.push(linea);
      return;
    }
    filas.push({
      linea,
      fecha,
      descripcion: (columnas.descripcion >= 0 ? c[columnas.descripcion] : "") || "Movimiento importado",
      monto,
      duplicado: false,
    });
  });

  return { ok: true, lectura: { filas: marcarDuplicados(filas, existentes), descartadas, columnas } };
}

const claveDia = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/**
 * Marca como duplicadas las filas que ya están cargadas: mismo día, mismo
 * importe y mismo sentido. Si hay dos iguales en el archivo y una sola cargada,
 * sólo una queda como duplicada.
 */
export function marcarDuplicados(filas: FilaImportada[], existentes: Transaccion[]): FilaImportada[] {
  const disponibles = new Map<string, number>();
  for (const t of existentes) {
    if (t.eliminado) continue;
    const signo = t.tipo === "ingreso" || t.tipo === "devolucion" ? 1 : -1;
    const k = `${claveDia(t.fecha)}|${Math.round(signo * t.monto * 100)}`;
    disponibles.set(k, (disponibles.get(k) ?? 0) + 1);
  }
  return filas.map((f) => {
    const k = `${claveDia(f.fecha)}|${Math.round(f.monto * 100)}`;
    const n = disponibles.get(k) ?? 0;
    if (n > 0) {
      disponibles.set(k, n - 1);
      return { ...f, duplicado: true };
    }
    return f;
  });
}

/** Categoría para un movimiento importado, con el diccionario de la carga rápida. */
export function categoriaDeImportado(descripcion: string, monto: number): string {
  if (monto > 0) return "Ingresos";
  const c = procesarTextoGasto(descripcion).categoria;
  return c === "Ingresos" || c === "Préstamos" ? "Sin categoría" : c;
}

/**
 * Crea los movimientos en la cuenta. Con `ajustarSaldo` también suma/resta al
 * saldo; sin eso se asume que el saldo de la cuenta ya los incluye (lo normal
 * si lo ajustaste al saldo real).
 */
export async function importarMovimientos(
  cuenta: Cuenta,
  filas: FilaImportada[],
  opciones: { ajustarSaldo?: boolean } = {},
): Promise<number> {
  if (cuenta.id == null) throw new Error("Elegí una cuenta.");
  const cuentaId = cuenta.id;
  return bovedaDB.transaction("rw", bovedaDB.cuentas, bovedaDB.transacciones, async () => {
    let neto = 0;
    for (const f of filas) {
      await bovedaDB.transacciones.add({
        cuenta_id: cuentaId,
        tipo: f.monto > 0 ? "ingreso" : "egreso",
        monto: Math.abs(f.monto),
        moneda: cuenta.moneda,
        categoria: categoriaDeImportado(f.descripcion, f.monto),
        descripcion: f.descripcion,
        fecha: f.fecha,
      });
      neto += f.monto;
    }
    if (opciones.ajustarSaldo && neto !== 0) {
      const actual = await bovedaDB.cuentas.get(cuentaId);
      if (actual) await bovedaDB.cuentas.update(cuentaId, { saldo: Math.round((actual.saldo + neto) * 100) / 100 });
    }
    return filas.length;
  });
}
