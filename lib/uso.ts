// TAOS Nube · Cuánto llevas usado de tu plan (para avisar ANTES de chocar con el límite). Con tu sesión (RLS) y tu id.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Recurso } from "./planes";

// Inicio del mes en la hora de CDMX (sin horario de verano desde 2022: UTC−6), igual que el límite de la base
export function inicioDelMesMx(ahora = new Date()): string {
  const [a, m] = ahora.toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" }).split("-");
  return `${a}-${m}-01T00:00:00-06:00`;
}

export async function usoFinanzas(db: SupabaseClient, usuario: string, ahora = new Date()): Promise<Record<Recurso, number>> {
  const { data: cuentas } = await db.from("accounts").select("id, tipo, es_ejemplo").eq("user_id", usuario);
  const reales = (cuentas ?? []).filter((c) => !c.es_ejemplo);
  const ejemplo = (cuentas ?? []).filter((c) => c.es_ejemplo).map((c) => c.id as string);
  let q = db.from("transactions").select("id", { count: "exact", head: true }).eq("user_id", usuario).gte("created_at", inicioDelMesMx(ahora));
  if (ejemplo.length) q = q.not("account_id", "in", `(${ejemplo.join(",")})`);
  const { count } = await q;
  return {
    cuentas: reales.filter((c) => c.tipo !== "credito").length,
    tarjetas: reales.filter((c) => c.tipo === "credito").length,
    movimientos_mes: count ?? 0,
  };
}
