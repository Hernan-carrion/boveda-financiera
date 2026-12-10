import { bovedaDB } from "./db";
import { desactivarPush } from "./push";
import { supabase } from "./supabase";
import { fijarUsuarioActivo, nombreBaseActual, NOMBRE_BASE_ORIGINAL } from "./usuarioLocal";

/**
 * Elimina la cuenta: borra en la nube todos sus datos y el usuario (lo hace la
 * Edge Function `eliminar-cuenta`, porque borrar un usuario de Supabase Auth
 * exige la service role key, que nunca viaja al navegador) y después la base
 * local de este dispositivo. No se puede deshacer.
 */
export async function eliminarMiCuenta(): Promise<void> {
  if (!supabase) throw new Error("Supabase no está configurado.");
  try {
    await desactivarPush();
  } catch {
    /* igual se elimina la cuenta */
  }
  const { data, error } = await supabase.functions.invoke("eliminar-cuenta", { body: { confirmar: true } });
  if (error || (data as { ok?: boolean } | null)?.ok !== true) {
    throw new Error("No se pudo eliminar la cuenta. Probá de nuevo en un rato.");
  }
  if (nombreBaseActual() !== NOMBRE_BASE_ORIGINAL) await bovedaDB.delete();
  fijarUsuarioActivo(null);
  await supabase.auth.signOut({ scope: "local" });
}
