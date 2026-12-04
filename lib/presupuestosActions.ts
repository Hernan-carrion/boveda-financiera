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

const CLAVE_COPIA = "presupuestos_copiados_mes";

const mesAnterior = (mes: string): string => {
  const [y, m] = mes.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/**
 * Copia al mes `mes` los presupuestos del mes anterior que todavía no estén
 * (mismos límites). Devuelve cuántos creó. Si el anterior no tiene, no hace nada.
 */
export async function copiarPresupuestosDelMesAnterior(mes: string): Promise<number> {
  return bovedaDB.transaction("rw", bovedaDB.presupuestos, async () => {
    const previos = await bovedaDB.presupuestos
      .filter((p) => !p.eliminado && p.mes === mesAnterior(mes))
      .toArray();
    const actuales = await bovedaDB.presupuestos.filter((p) => !p.eliminado && p.mes === mes).toArray();
    const ya = new Set(actuales.map((p) => `${p.categoria}|${p.moneda}`));
    let creados = 0;
    for (const p of previos) {
      if (ya.has(`${p.categoria}|${p.moneda}`)) continue;
      await guardarPresupuesto({ categoria: p.categoria, monto_limite: p.monto_limite, moneda: p.moneda, mes });
      creados += 1;
    }
    return creados;
  });
}

/**
 * Al empezar un mes, copia solos los presupuestos del anterior — una sola vez
 * por mes (queda anotado), así si los borrás a propósito no vuelven a aparecer.
 */
export async function copiarPresupuestosAlEmpezarElMes(mes: string): Promise<number> {
  const marca = await bovedaDB.configuracion.where("clave").equals(CLAVE_COPIA).first();
  if (marca?.valor === mes) return 0;
  const creados = await copiarPresupuestosDelMesAnterior(mes);
  const ahora = new Date().toISOString();
  if (marca?.id != null) await bovedaDB.configuracion.update(marca.id, { valor: mes, last_updated: ahora });
  else await bovedaDB.configuracion.add({ clave: CLAVE_COPIA, valor: mes, last_updated: ahora });
  return creados;
}
