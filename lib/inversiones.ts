import { bovedaDB, type Inversion } from "./db";

/**
 * Inversiones vigentes, la más nueva primero. Las borradas (`eliminado`) se
 * conservan en la base para que el borrado se sincronice, pero ninguna
 * pantalla ni cálculo debe verlas: leer siempre por acá.
 */
export function leerInversiones(): Promise<Inversion[]> {
  return bovedaDB.inversiones
    .reverse()
    .filter((i) => !i.eliminado)
    .toArray();
}
