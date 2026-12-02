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

/**
 * Convierte una previsión de gasto o ingreso en un movimiento real: lo anota
 * en la cuenta elegida, ajusta su saldo y marca la previsión como cumplida.
 * Si la previsión se repite no se marca (la repetición no se tilda por mes):
 * cada llamada registra el movimiento de esa vez.
 *
 * Todo ocurre en una sola transacción, así un doble toque no registra dos
 * veces: la segunda ve la previsión ya cumplida y falla.
 */
export async function registrarPrevisionComoMovimiento(
  id: number,
  cuenta_id: number,
  monto?: number,
): Promise<number> {
  return bovedaDB.transaction(
    "rw",
    bovedaDB.previsiones,
    bovedaDB.cuentas,
    bovedaDB.transacciones,
    async () => {
      const p = await bovedaDB.previsiones.get(id);
      if (!p || p.eliminado) throw new Error("La previsión ya no existe.");
      if (p.tipo !== "gasto" && p.tipo !== "ingreso") {
        throw new Error("Sólo un gasto o un ingreso se puede registrar como movimiento.");
      }
      if (p.repetir === "ninguna" && p.cumplida) throw new Error("Esta previsión ya está cumplida.");

      const cuenta = await bovedaDB.cuentas.get(cuenta_id);
      if (!cuenta || cuenta.id == null) throw new Error("Elegí una cuenta.");
      if (cuenta.moneda !== p.moneda) {
        throw new Error(`La cuenta es en ${cuenta.moneda} y la previsión en ${p.moneda}.`);
      }

      const importe = monto ?? p.monto;
      if (!(Number.isFinite(importe) && importe > 0)) throw new Error("El monto tiene que ser mayor a 0.");

      const tipo = p.tipo === "gasto" ? "egreso" : "ingreso";
      await bovedaDB.cuentas.update(cuenta.id, {
        saldo: cuenta.saldo + (tipo === "egreso" ? -importe : importe),
      });
      const transaccionId = await bovedaDB.transacciones.add({
        cuenta_id: cuenta.id,
        tipo,
        monto: importe,
        moneda: p.moneda,
        categoria: "Sin categoría",
        descripcion: p.titulo,
        fecha: new Date().toISOString(),
      });
      if (p.repetir === "ninguna") await bovedaDB.previsiones.update(id, { cumplida: true });
      return Number(transaccionId);
    },
  );
}
