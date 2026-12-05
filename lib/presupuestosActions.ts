import { bovedaDB, type Moneda } from "./db";

/**
 * Altas y bajas de presupuestos y metas de ahorro. El borrado es lógico
 * (`eliminado`): la sync sólo hace upsert, así que una fila borrada de verdad
 * la resucita el próximo pull de otro dispositivo.
 */

export async function borrarPresupuesto(id: number): Promise<void> {
  await bovedaDB.presupuestos.update(id, { eliminado: true, last_updated: new Date().toISOString() });
}

export async function borrarMeta(id: number): Promise<void> {
  await bovedaDB.metas_ahorro.update(id, { eliminado: true, last_updated: new Date().toISOString() });
}

/**
 * Crea el presupuesto de una categoría para un mes, o le cambia el límite si ya
 * existe (también si estaba borrado: lo revive). Devuelve si lo creó o lo actualizó.
 */
export async function guardarPresupuesto(datos: {
  categoria: string;
  monto_limite: number;
  moneda: Moneda;
  mes: string;
}): Promise<"creado" | "actualizado"> {
  if (!(datos.monto_limite > 0)) throw new Error("El límite tiene que ser mayor a 0.");
  return bovedaDB.transaction("rw", bovedaDB.presupuestos, async () => {
    const ahora = new Date().toISOString();
    const existente = await bovedaDB.presupuestos
      .filter((p) => p.categoria === datos.categoria && p.mes === datos.mes && p.moneda === datos.moneda)
      .first();
    if (existente?.id != null) {
      await bovedaDB.presupuestos.update(existente.id, {
        monto_limite: datos.monto_limite,
        eliminado: false,
        last_updated: ahora,
      });
      return "actualizado";
    }
    await bovedaDB.presupuestos.add({ ...datos, last_updated: ahora });
    return "creado";
  });
}
