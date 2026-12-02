// TAOS Nube · Planes Gratis y Pro (freemium aprobado por Rigo). Reglas puras, sin red.
// Regla: Gratis resuelve una necesidad real; Pro la resuelve con más profundidad, capacidad, automatización y continuidad.
// Los límites con número los hace cumplir la base de datos (supabase/nube/planes.sql); aquí están los mismos números
// para explicarlos en pantalla y las funciones que son solo de Pro. Ya no existe el «solo lectura» por no pagar.
import { puedeEscribir, type Suscripcion } from "./suscripcion";

export type Plan = "gratis" | "pro";

// Pro = activa, en periodo de gracia o cancelada pero todavía pagada (las mismas reglas de la suscripción)
export const planDe = (s: Suscripcion | null, ahora = Date.now()): Plan => (puedeEscribir(s, ahora) ? "pro" : "gratis");

// Mismos números que public.taos_tope() en supabase/nube/planes.sql (una prueba revisa que coincidan)
export const LIMITES = {
  gratis: { cuentas: 3, tarjetas: 1, movimientos_mes: 100 },
  pro: { cuentas: null, tarjetas: null, movimientos_mes: 500 },
} as const satisfies Record<Plan, Record<string, number | null>>;
export type Recurso = keyof typeof LIMITES.gratis;

// Cada límite en una frase (para el candado 🔒 y el aviso al topar)
export const FRASES: Record<Recurso, string> = {
  cuentas: "En Gratis tienes hasta 3 cuentas (débito, efectivo o ahorro). Con Pro, todas las que quieras.",
  tarjetas: "En Gratis tienes 1 tarjeta de crédito. Con Pro, todas las que quieras.",
  movimientos_mes: "En Gratis registras hasta 100 movimientos al mes (Pro: 500). Se reinicia el día 1.",
};

// Aviso cuando ya casi llegas (Pro, 450 de 500), para ver cuánta gente se acerca
export const AVISO_CERCA = { movimientos_mes: 450 } as const;

// Funciones que son solo de Pro (pantallas y acciones). Medicinas, exportar y borrar tu cuenta: siempre gratis.
export const FUNCIONES_PRO = {
  prestamos: "Me deben (préstamos a otras personas y sus cobros)",
  creditos: "Mis créditos (carro, personal, nómina, hipoteca)",
  suscripciones: "Mis suscripciones y meses sin intereses",
  rendimientos: "Rendimientos de tus cajitas, calculados solos",
  avisos_pago: "Avisos al celular antes del pago de tarjetas, créditos y suscripciones",
  correos_banco: "Avisos del banco leídos de tu Gmail",
  gastos: "Mis gastos: comparación contra el mes anterior",
  hormiga_proyeccion: "Gastos hormiga: «¿y si sigues así?»",
  ticket_productos: "Foto del ticket separada por producto",
  reportes: "Reportes avanzados: reporte del mes, reporte de la semana y descarga de movimientos en Excel",
  historial: "Historial completo (Gratis muestra los últimos 3 meses)",
} as const;
export type FuncionPro = keyof typeof FUNCIONES_PRO;

// Métodos del repositorio que solo Pro puede usar (crear o cambiar; borrar siempre se puede)
export const METODOS_PRO: Record<string, FuncionPro> = {
  crearPrestamo: "prestamos",
  editarPrestamo: "prestamos",
  crearCredito: "creditos",
  editarCredito: "creditos",
};

export const HISTORIAL_GRATIS_MESES = 3;

export const tieneFuncion = (plan: Plan, _f: FuncionPro) => plan === "pro";

export function mensajeFuncionPro(f: FuncionPro): string {
  return `🔒 Pro · ${FUNCIONES_PRO[f]}. Pruébalo 7 días gratis o suscríbete para usarlo.`;
}

// Aviso de la base de datos (TAOS_LIMITE:<recurso> o TAOS_SOLO_LECTURA:<recurso>) → palabras sencillas
export function mensajeDeLimite(texto: string): string | null {
  const m = /TAOS_(LIMITE|SOLO_LECTURA):(\w+)/.exec(texto);
  if (!m) return null;
  const recurso = m[2] as Recurso;
  const frase = FRASES[recurso] ?? "Llegaste al límite de tu plan.";
  if (m[1] === "SOLO_LECTURA")
    return `🔒 Esta ${recurso === "tarjetas" ? "tarjeta" : "cuenta"} quedó fuera del plan Gratis: la puedes ver y borrar, pero no cambiar. ${frase}`;
  return `🔒 Llegaste al límite. ${frase}`;
}

// Fecha desde la que Gratis ve su historial (AAAA-MM-DD, primer día del mes de hace 2 meses → 3 meses a la vista)
export function inicioHistorial(plan: Plan, hoy: string): string | null {
  if (plan === "pro") return null;
  const [a, m] = hoy.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 - (HISTORIAL_GRATIS_MESES - 1), 1));
  return d.toISOString().slice(0, 10);
}

// ¿Cuánto te queda? «cerca» = te queda el 10% o menos (90 de 100, 450 de 500; con topes chicos, te queda 1)
export type NivelUso = "ok" | "cerca" | "lleno";
export function estadoDeUso(plan: Plan, recurso: Recurso, usados: number): { tope: number | null; quedan: number | null; nivel: NivelUso } {
  const tope = LIMITES[plan][recurso];
  if (tope === null) return { tope, quedan: null, nivel: "ok" };
  const quedan = Math.max(0, tope - usados);
  const nivel: NivelUso = quedan === 0 ? "lleno" : quedan <= Math.max(1, Math.floor(tope * 0.1)) ? "cerca" : "ok";
  return { tope, quedan, nivel };
}

export const NOMBRE_RECURSO: Record<Recurso, [string, string]> = {
  cuentas: ["cuenta", "cuentas"],
  tarjetas: ["tarjeta de crédito", "tarjetas de crédito"],
  movimientos_mes: ["movimiento este mes", "movimientos este mes"],
};
