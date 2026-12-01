import { bovedaDB, type Moneda, type RepeticionPrevision, type TipoPrevision } from "./db";

/**
 * Acciones del calendario de previsiones. Una previsión es sólo una nota con
 * fecha y monto: no mueve plata ni toca saldos. El borrado es lógico
 * (`eliminado`) porque la sync es upsert-only: un borrado físico lo resucita
 * el próximo pull de otro dispositivo.
 */

export interface DatosPrevision {
  tipo: TipoPrevision;
  titulo: string;
  fecha: string; // "yyyy-MM-dd"
  monto: number;
  moneda: Moneda;
  repetir: RepeticionPrevision;
  nota?: string;
}

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Valida y deja los datos listos para guardar (monto 0 en las notas). */
function normalizar(datos: DatosPrevision): DatosPrevision {
  const titulo = datos.titulo.trim();
  if (!titulo) throw new Error("Escribí un título.");
  if (!RE_FECHA.test(datos.fecha) || Number.isNaN(Date.parse(datos.fecha))) {
    throw new Error("Elegí una fecha válida.");
  }
  const esNota = datos.tipo === "nota";
  if (!esNota && !(Number.isFinite(datos.monto) && datos.monto > 0)) {
    throw new Error("El monto tiene que ser mayor a 0.");
  }
  const nota = datos.nota?.trim();
  return {
    ...datos,
    titulo,
    monto: esNota ? 0 : datos.monto,
    nota: nota ? nota : undefined,
  };
}

export async function crearPrevision(datos: DatosPrevision): Promise<number> {
  const limpio = normalizar(datos);
  return Number(await bovedaDB.previsiones.add({ ...limpio, cumplida: false }));
}

export async function actualizarPrevision(id: number, datos: DatosPrevision): Promise<void> {
  const limpio = normalizar(datos);
  await bovedaDB.previsiones.update(id, {
    ...limpio,
    // `update` ignora los undefined: la nota borrada tiene que quedar vacía de verdad.
    nota: limpio.nota ?? "",
  });
}

export async function marcarPrevisionCumplida(id: number, cumplida: boolean): Promise<void> {
  await bovedaDB.previsiones.update(id, { cumplida });
}

export async function borrarPrevision(id: number): Promise<void> {
  await bovedaDB.previsiones.update(id, { eliminado: true });
}
