import { CLAVE_PUSH_ALERTA_SALDO, CLAVE_PUSH_CIERRE_DIA } from "./clavesConfig";
import { cierreDelDia } from "./cierreDia";
import type { Cuenta, DeudaTarjeta, DiaTrabajado, Prevision, Suscripcion, Tarjeta, Transaccion } from "./db";
import { FERIADOS } from "./feriados";
import { sueldoCobradoPorDia, type DatosCalendario } from "./previsiones";
import { riesgoDelMes } from "./riesgo";
import { construirConfigSueldoDiario, inicioCobrosSueldo } from "./sueldoDiarioConfig";

/**
 * Armado de los avisos push de "saldo en riesgo" y "cierre del día". Es lógica
 * pura (sin Dexie ni red) que corre en el servidor: la Edge Function
 * `send-alertas` la empaqueta con `npm run build:alertas`. Reusa los mismos
 * cálculos que la app (`riesgoDelMes`, `cierreDelDia`) para que el aviso y la
 * pantalla digan lo mismo.
 *
 * La app calcula todo con la hora local del dispositivo; el servidor no tiene
 * la hora de Argentina, así que acá se construyen fechas "de pared" (los
 * campos de la fecha local valen lo que marca el reloj en Argentina, UTC−3,
 * sin horario de verano) y se mueven los timestamps de los movimientos igual.
 */

const OFFSET_ARGENTINA_MS = 3 * 60 * 60 * 1000;

export interface FilasServidor {
  cuentas: Cuenta[];
  transacciones: Transaccion[];
  previsiones: Prevision[];
  suscripciones: Suscripcion[];
  tarjetas: Tarjeta[];
  deudas_tarjetas: DeudaTarjeta[];
  configuracion: { clave: string; valor: string }[];
  dias_trabajados: DiaTrabajado[];
}

/** Suscripción push tal como se guarda en `push_subscriptions`. */
export interface SuscripcionPush {
  id: number;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * Agrupa las suscripciones por usuario: cada aviso se calcula con los datos de
 * UN usuario y se manda sólo a SUS dispositivos. El servidor usa la service
 * role (ve las filas de todos), así que esta separación es la que evita que un
 * usuario reciba datos de otro.
 */
export function agruparSuscripcionesPorUsuario(subs: SuscripcionPush[]): Map<string, SuscripcionPush[]> {
  const porUsuario = new Map<string, SuscripcionPush[]>();
  for (const sub of subs) {
    if (!sub.user_id) continue;
    porUsuario.set(sub.user_id, [...(porUsuario.get(sub.user_id) ?? []), sub]);
  }
  return porUsuario;
}

export interface Aviso {
  title: string;
  body: string;
  /** Ruta dentro de la app a abrir al tocar el aviso. */
  url: string;
}

/** Fecha cuyos campos locales son la hora de pared de Argentina en ese instante. */
function paredArgentina(instanteMs: number): Date {
  const a = new Date(instanteMs - OFFSET_ARGENTINA_MS);
  return new Date(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate(), a.getUTCHours(), a.getUTCMinutes(), a.getUTCSeconds());
}

/** Quita los null que devuelve Postgres (la app usa undefined para "sin dato"). */
export function sinNulos<T extends object>(fila: T): T {
  return Object.fromEntries(Object.entries(fila).filter(([, v]) => v !== null)) as T;
}

export interface Contexto {
  hoy: Date;
  datos: DatosCalendario;
  cuentas: Cuenta[];
  transacciones: Transaccion[];
  leer: (clave: string) => string | undefined;
}

/** Desde cuándo (ISO real) hay que traer los movimientos para calcular el sueldo y el cierre. */
export function desdeMovimientos(configuracion: FilasServidor["configuracion"], ahoraMs: number): string {
  const leer = leerDe(configuracion);
  const desdePared = new Date(inicioCobrosSueldo(construirConfigSueldoDiario(leer), paredArgentina(ahoraMs)));
  // Margen de un día para cubrir el desfase entre hora de pared y real.
  return new Date(desdePared.getTime() - 24 * 60 * 60 * 1000).toISOString();
}

const leerDe = (configuracion: FilasServidor["configuracion"]) => {
  const m = new Map(configuracion.map((f) => [f.clave, f.valor]));
  return (clave: string) => m.get(clave);
};

export function armarContexto(filas: FilasServidor, ahoraMs: number): Contexto {
  const hoy = paredArgentina(ahoraMs);
  const leer = leerDe(filas.configuracion);
  const transacciones = filas.transacciones.map((t) => {
    const fila = sinNulos(t);
    const ms = new Date(fila.fecha).getTime();
    return Number.isNaN(ms) ? fila : { ...fila, fecha: paredArgentina(ms).toISOString() };
  });
  const datos: DatosCalendario = {
    previsiones: filas.previsiones.map(sinNulos),
    suscripciones: filas.suscripciones.map(sinNulos),
    tarjetas: filas.tarjetas.map(sinNulos),
    deudas: filas.deudas_tarjetas.map(sinNulos),
    sueldoDiario: construirConfigSueldoDiario(leer, filas.dias_trabajados.map(sinNulos)),
    feriados: FERIADOS,
    sueldoCobradoPorDia: sueldoCobradoPorDia(transacciones),
  };
  return { hoy, datos, cuentas: filas.cuentas.map(sinNulos), transacciones, leer };
}

const pesos = (n: number) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("es-AR")}`;
const diaMes = (fecha: string) => `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;

/** Aviso de saldo en riesgo: sólo si el saldo estimado llega a negativo este mes (y no se apagó). */
export function avisoSaldoEnRiesgo(c: Contexto): Aviso | null {
  if (c.leer(CLAVE_PUSH_ALERTA_SALDO) === "0") return null;
  const r = riesgoDelMes(c.datos, c.cuentas, c.hoy);
  if (!r?.primerDiaNegativo) return null;
  return {
    title: "⚠️ Saldo en riesgo",
    body:
      `El ${diaMes(r.primerDiaNegativo.fecha)} quedarías en ${pesos(r.primerDiaNegativo.saldo)}. ` +
      (r.gastoDiarioSeguro > 0
        ? `Podés gastar hasta ${pesos(r.gastoDiarioSeguro)} por día de más.`
        : "No hay margen para gastos extra este mes."),
    url: "/calendario/",
  };
}

/** Aviso del cierre del día: lo que pasó hoy contra lo previsto y lo que quedó pendiente. */
export function avisoCierreDelDia(c: Contexto): Aviso | null {
  if (c.leer(CLAVE_PUSH_CIERRE_DIA) === "0") return null;
  const r = cierreDelDia(c.datos, c.transacciones, c.hoy);
  const partes: string[] = [];
  if (r.cantidadMovimientos === 0) partes.push("Hoy no cargaste movimientos: ¿hubo gastos?");
  else partes.push(`Hoy: gastaste ${pesos(r.gastos)}${r.ingresos > 0 ? ` e ingresaron ${pesos(r.ingresos)}` : ""}.`);
  if (r.pendientes.length > 0) {
    const nombres = r.pendientes.slice(0, 3).map((o) => o.titulo).join(", ");
    partes.push(`Quedan ${r.pendientes.length} previstos sin cumplir (${nombres}${r.pendientes.length > 3 ? "…" : ""}).`);
  }
  return { title: "🌙 Cierre del día", body: partes.join(" "), url: "/hoy/" };
}
