// TAOS Nube · Piloto cerrado: medición mínima en el servidor (tabla public.piloto_eventos, supabase/nube/piloto.sql).
// Solo en Nube. Nunca guarda correo ni nombre: solo el id interno de la cuenta. Si algo falla, la app sigue igual
// (medir nunca debe romper lo que la persona está haciendo).
import type { SupabaseClient } from "@supabase/supabase-js";
import { esNube } from "./modo";

export type AppTaos = "finanzas" | "fit" | "cerebro" | "panel";
export type EventoPiloto = "limite" | "prueba_inicio" | "actividad" | "borrado" | "salida";
export const APP: AppTaos = "finanzas";

// Producto de la prueba de Pro de 7 días del piloto (sin Google Play y sin cobro)
export const PRODUCTO_PRUEBA = "prueba_taos_7d";
export const DIAS_PRUEBA = 7;

const hoyMx = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const g = globalThis as unknown as { __actividad?: Map<string, string> };

export async function registrar(admin: SupabaseClient, cuenta: string, evento: EventoPiloto, detalle: Record<string, unknown> = {}, app: AppTaos = APP) {
  if (!esNube()) return;
  try {
    const { error } = await admin.from("piloto_eventos").insert({ cuenta, app, evento, detalle });
    // 23505 = ya estaba registrado hoy (actividad o el mismo límite): no es error
    if (error && error.code !== "23505" && error.code !== "42P01") console.error("Piloto:", error.code, error.message);
  } catch (e) {
    console.error("Piloto:", e instanceof Error ? e.message : String(e));
  }
}

// «Usó la app hoy»: una vez al día por cuenta (también se cuida en memoria para no ir a la base en cada página)
export async function registrarActividad(admin: () => SupabaseClient, cuenta: string) {
  if (!esNube()) return;
  const mapa = (g.__actividad ??= new Map());
  const hoy = hoyMx();
  if (mapa.get(cuenta) === hoy) return;
  mapa.set(cuenta, hoy);
  if (mapa.size > 5000) mapa.clear();
  await registrar(admin(), cuenta, "actividad");
}

// Prueba de Pro de 7 días: una sola vez por cuenta. Se apoya en la llave primaria de suscripciones (user_id):
// si ya hay una fila (otra prueba, aunque haya vencido, o una suscripción), no se crea otra. Sin cobro ni tarjeta.
export type ResultadoPrueba = { ok: true; vence: string } | { ok: false; mensaje: string };
export async function iniciarPrueba(admin: SupabaseClient, cuenta: string, ahora = Date.now()): Promise<ResultadoPrueba> {
  const vence = new Date(ahora + DIAS_PRUEBA * 24 * 3600 * 1000).toISOString();
  const { error } = await admin.from("suscripciones").insert({
    user_id: cuenta,
    estado: "cancelada", // «cancelada pero pagada hasta…»: es Pro hasta que vence y luego regresa sola a Gratis
    producto: PRODUCTO_PRUEBA,
    token_huella: `prueba-${cuenta}`,
    token_compra: "prueba-sin-cobro",
    vence,
    renovacion_automatica: false,
    prueba_gratis: true,
    reconocida: true,
  });
  if (error?.code === "23505") return { ok: false, mensaje: "Ya usaste tu prueba de Pro de 7 días (es una por cuenta)." };
  if (error) return { ok: false, mensaje: "No se pudo empezar la prueba. Intenta otra vez en un momento." };
  await registrar(admin, cuenta, "prueba_inicio", { vence });
  return { ok: true, vence };
}

// ¿Puede empezar la prueba? Solo si nunca ha tenido suscripción ni prueba
export async function pruebaDisponible(admin: SupabaseClient, cuenta: string): Promise<boolean> {
  if (!esNube()) return false;
  const { data, error } = await admin.from("suscripciones").select("user_id").eq("user_id", cuenta).maybeSingle();
  return !error && !data;
}

// Durante el piloto no se cobra nada: se ocultan los botones de pago y solo se ofrece la prueba
export const esPiloto = (v: Record<string, string | undefined> = process.env) => v.TAOS_PILOTO?.trim() === "1";

// Formulario de salida: 3 respuestas cortas
export function respuestasDeSalida(f: FormData) {
  const corto = (k: string) => String(f.get(k) ?? "").trim().slice(0, 500);
  return { por_que: corto("por_que"), falto: corto("falto"), gusto: corto("gusto") };
}
