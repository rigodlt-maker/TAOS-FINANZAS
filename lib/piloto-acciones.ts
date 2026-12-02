"use server";
// TAOS Nube · Piloto: acciones con sesión (prueba de 7 días y formulario de salida). El id sale SIEMPRE de tu sesión.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { esNube } from "./modo";
import { iniciarPrueba, registrar, respuestasDeSalida } from "./piloto";
import { clienteAdmin } from "./supabase/admin";
import { clienteServidor } from "./supabase/servidor";

async function cuentaDeLaSesion(): Promise<string> {
  const { data } = await (await clienteServidor()).auth.getClaims();
  const id = data?.claims?.sub;
  if (typeof id !== "string") redirect("/login");
  return id;
}

export async function empezarPrueba(): Promise<{ ok: boolean; mensaje: string }> {
  if (!esNube()) return { ok: false, mensaje: "La prueba de Pro es de TAOS Nube." };
  const r = await iniciarPrueba(clienteAdmin(), await cuentaDeLaSesion());
  if (!r.ok) return r;
  revalidatePath("/", "layout");
  const dia = new Date(r.vence).toLocaleDateString("es-MX", { day: "numeric", month: "long", timeZone: "America/Mexico_City" });
  return { ok: true, mensaje: `Listo: tienes Pro hasta el ${dia}. Sin cobro; al terminar regresas a Gratis y no se borra nada.` };
}

export async function enviarSalida(f: FormData) {
  if (!esNube()) redirect("/");
  const r = respuestasDeSalida(f);
  if (r.por_que || r.falto || r.gusto) await registrar(clienteAdmin(), await cuentaDeLaSesion(), "salida", r);
  redirect("/salida?gracias=1");
}
