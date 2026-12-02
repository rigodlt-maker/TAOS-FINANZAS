import { redirect } from "next/navigation";
import { cache } from "react";
import { repoMemoria } from "./datos/memoria";
import type { Repo } from "./datos/repo";
import { repoSupabase } from "./datos/supabase";
import { correoPermitido, supabaseConfigurado } from "./supabase/config";
import { clienteServidor } from "./supabase/servidor";
import { conPlan } from "./candado";
import { esNube } from "./modo";
import type { Plan } from "./planes";
import { registrar, registrarActividad } from "./piloto";
import { suscripcionDe } from "./suscripcion-servidor";
import { clienteAdmin } from "./supabase/admin";

// Datos del usuario con sesión; en modo demostración usa la memoria con datos de ejemplo
export const obtenerRepo = cache(async (): Promise<Repo> => {
  if (!supabaseConfigurado()) return repoMemoria();
  const db = await clienteServidor();
  const { data } = await db.auth.getClaims();
  if (!data?.claims?.sub) redirect("/login");
  if (!correoPermitido(data.claims.email as string | undefined)) redirect("/acceso-denegado");
  const repo = repoSupabase(db, data.claims.sub);
  // Nube: plan Gratis o Pro (la suscripción se lee con la llave secreta y TU user_id); ver lib/candado.ts
  if (esNube()) {
    const cuenta = data.claims.sub;
    // Piloto: «usó la app hoy» (una vez al día) y la primera vez al día que topa un límite (sin correo ni nombre)
    await registrarActividad(clienteAdmin, cuenta);
    return conPlan(repo, () => suscripcionDe(clienteAdmin(), cuenta), undefined, (recurso) => registrar(clienteAdmin(), cuenta, "limite", { recurso }));
  }
  return repo;
});

// Id de la sesión actual, para marcar de quién es cada borrador guardado sin internet (S15-R6). Demo: "demo".
// Plan de la sesión: en tu versión propia (y en la demostración) todo está incluido; en Nube, Gratis o Pro
export const planActual = cache(async (): Promise<Plan> => {
  if (!esNube() || !supabaseConfigurado()) return "pro";
  const repo = (await obtenerRepo()) as Repo & { plan?: () => Promise<Plan> };
  return repo.plan ? repo.plan() : "pro";
});

export const duenoActual = cache(async (): Promise<string> => {
  if (!supabaseConfigurado()) return "demo";
  const db = await clienteServidor();
  const { data } = await db.auth.getClaims();
  if (!data?.claims?.sub) redirect("/login");
  return data.claims.sub;
});

export const correoActual = cache(async (): Promise<string | null> => {
  if (!supabaseConfigurado()) return null;
  const db = await clienteServidor();
  const { data } = await db.auth.getClaims();
  return (data?.claims?.email as string | undefined) ?? null;
});
