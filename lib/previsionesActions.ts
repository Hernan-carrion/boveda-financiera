import { bovedaDB, type Moneda, type RepeticionPrevision, type TipoPrevision } from "./db";
import { TITULO_SUELDO, fechaIso, ocurrenciaParaConciliar } from "./previsiones";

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

/**
 * Marca o desmarca una previsión como cumplida. Si se repite, se cumple una
 * ocurrencia por vez: `periodo` ("yyyy-MM") es el mes de la que se toca (por
 * defecto el actual).
 */
export async function marcarPrevisionCumplida(
  id: number,
  cumplida: boolean,
  periodo: string = fechaIso(new Date().getFullYear(), new Date().getMonth(), 1).slice(0, 7),
): Promise<void> {
  await bovedaDB.transaction("rw", bovedaDB.previsiones, async () => {
    const p = await bovedaDB.previsiones.get(id);
    if (!p) return;
    if (p.repetir === "ninguna") {
      await bovedaDB.previsiones.update(id, { cumplida });
      return;
    }
    const meses = (p.cumplidas_meses ?? []).filter((m) => m !== periodo);
    await bovedaDB.previsiones.update(id, { cumplidas_meses: cumplida ? [...meses, periodo].sort() : meses });
  });
}

export async function borrarPrevision(id: number): Promise<void> {
  await bovedaDB.previsiones.update(id, { eliminado: true });
}

/**
 * Marca o desmarca un cobro de sueldo previsto en `fecha` (un toque en el
 * calendario). Si ese día no hay sueldo lo crea (ingreso en pesos, no se
 * repite) y devuelve "agregado"; si ya hay uno lo quita y devuelve "quitado".
 *
 * Quitar es un borrado lógico y volver a marcar reutiliza esa fila, así
 * alternar un día muchas veces no llena la base de filas borradas. Un sueldo
 * ya cumplido (cobrado y registrado) no se quita desde acá. Todo corre en una
 * transacción para que un doble toque no deje dos sueldos el mismo día.
 */
export async function alternarSueldoPrevisto(
  fecha: string,
  monto: number,
): Promise<"agregado" | "quitado"> {
  return bovedaDB.transaction("rw", bovedaDB.previsiones, async () => {
    const delDia = await bovedaDB.previsiones
      .filter(
        (p) =>
          p.fecha === fecha &&
          p.tipo === "ingreso" &&
          p.titulo === TITULO_SUELDO &&
          p.repetir === "ninguna",
      )
      .toArray();

    const activos = delDia.filter((p) => !p.eliminado);
    if (activos.length > 0) {
      if (activos.some((p) => p.cumplida)) throw new Error("Ese sueldo ya está cobrado.");
      for (const p of activos) {
        if (p.id != null) await bovedaDB.previsiones.update(p.id, { eliminado: true });
      }
      return "quitado";
    }

    const limpio = normalizar({
      tipo: "ingreso",
      titulo: TITULO_SUELDO,
      fecha,
      monto,
      moneda: "ARS",
      repetir: "ninguna",
    });
    const borrado = delDia.find((p) => p.id != null);
    if (borrado?.id != null) {
      await bovedaDB.previsiones.update(borrado.id, {
        monto: limpio.monto,
        cumplida: false,
        eliminado: false,
      });
    } else {
      await bovedaDB.previsiones.add({ ...limpio, cumplida: false });
    }
    return "agregado";
  });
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
      const ahora = new Date();
      const periodo = fechaIso(ahora.getFullYear(), ahora.getMonth(), 1).slice(0, 7);
      const transaccionId = await bovedaDB.transacciones.add({
        cuenta_id: cuenta.id,
        tipo,
        monto: importe,
        moneda: p.moneda,
        categoria: "Sin categoría",
        descripcion: p.titulo,
        fecha: ahora.toISOString(),
        prevision_id: id,
        prevision_periodo: periodo,
      });
      // Una sola vez: se tilda la previsión; si se repite, la ocurrencia de este mes.
      await marcarPrevisionCumplida(id, true, periodo);
      return Number(transaccionId);
    },
  );
}

/**
 * Tilda como cumplida la previsión que corresponde a un movimiento recién
 * registrado (mismo tipo, moneda y monto, fecha cercana), para que el saldo
 * estimado no la reste otra vez: ya está en la cuenta. Hay que llamarla dentro
 * de la misma transacción de Dexie que registra el movimiento, con
 * `bovedaDB.previsiones` entre las tablas. Devuelve el id de la previsión tildada (si es repetida, sólo cumple la ocurrencia de ese mes) y, si se le pasa
 * el id del movimiento, deja anotado el vínculo en él.
 */
export async function conciliarPrevision(
  mov: {
    tipo: "egreso" | "ingreso";
    moneda: Moneda;
    monto: number;
  },
  transaccionId?: number,
): Promise<number | null> {
  const ahora = new Date();
  const o = ocurrenciaParaConciliar(await bovedaDB.previsiones.toArray(), {
    tipo: mov.tipo === "egreso" ? "gasto" : "ingreso",
    moneda: mov.moneda,
    monto: mov.monto,
    fecha: fechaIso(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()),
  });
  const id = o?.prevision?.id;
  if (o == null || id == null) return null;
  // Se llama dentro de la transacción del movimiento: `marcarPrevisionCumplida` abre una anidada, que Dexie admite.
  const periodo = o.fecha.slice(0, 7);
  await marcarPrevisionCumplida(id, true, periodo);
  // Se anota el vínculo en el movimiento: borrarlo después deja la previsión pendiente otra vez.
  if (transaccionId != null) {
    await bovedaDB.transacciones.update(transaccionId, { prevision_id: id, prevision_periodo: periodo });
  }
  return id;
}

/** Vuelve a dejar pendiente la previsión que cumplió un movimiento (al borrarlo). Va dentro de su transacción. */
export async function reabrirPrevisionDe(tx: { prevision_id?: number | null; prevision_periodo?: string | null }): Promise<void> {
  if (tx.prevision_id == null) return;
  await marcarPrevisionCumplida(tx.prevision_id, false, tx.prevision_periodo ?? undefined);
}
