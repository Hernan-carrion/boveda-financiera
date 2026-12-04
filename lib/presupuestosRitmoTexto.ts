import type { AvancePresupuesto } from "./presupuestos";
import { formatMoneda } from "./utils";

/** Frase corta sobre el ritmo del gasto, o null si no hay nada que decir. */
export function textoDeRitmo(a: AvancePresupuesto): string | null {
  const r = a.ritmo;
  if (!r || a.estado === "excedido") return null;
  if (r.sePasa && r.diaEnQueSePasa != null) {
    return `A este ritmo te pasás el día ${r.diaEnQueSePasa} (cerrarías el mes en ${formatMoneda(r.proyectado, a.presupuesto.moneda)}).`;
  }
  if (r.sePasa) return `A este ritmo cerrarías el mes en ${formatMoneda(r.proyectado, a.presupuesto.moneda)}.`;
  return null;
}
