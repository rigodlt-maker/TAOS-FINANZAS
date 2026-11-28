// TAOS Nube · Planes (freemium). Ya NO hay «solo lectura» por no pagar: sin suscripción eres plan Gratis y guardas
// dentro de sus límites. Este envoltorio del repositorio de la sesión hace dos cosas:
//   1. Las funciones que son solo de Pro (METODOS_PRO en lib/planes.ts) se rechazan en Gratis con un mensaje claro.
//   2. Los límites con número (cuentas, tarjetas, movimientos al mes) los cuida la base de datos; si avisa
//      «TAOS_LIMITE…», aquí se traduce a palabras sencillas.
// Borrar siempre se puede. Descargar tus datos, borrar tu cuenta y los avisos automáticos no pasan por aquí.
import { mensajeDeLimite, mensajeFuncionPro, METODOS_PRO, planDe, type Plan } from "./planes";
import type { Suscripcion } from "./suscripcion";

export function conPlan<T extends object>(repo: T, leerSuscripcion: () => Promise<Suscripcion | null>, ahora = () => Date.now()): T & { plan: () => Promise<Plan> } {
  let revision: Promise<Suscripcion | null> | null = null; // una sola consulta por petición
  const plan = async () => planDe(await (revision ??= leerSuscripcion().catch(() => null)), ahora());
  return new Proxy(repo, {
    get(objetivo, prop, receptor) {
      if (prop === "plan") return plan;
      const valor = Reflect.get(objetivo, prop, receptor);
      if (typeof valor !== "function" || typeof prop !== "string") return valor;
      const funcion = METODOS_PRO[prop];
      return async (...args: unknown[]) => {
        if (funcion && (await plan()) !== "pro") throw new Error(mensajeFuncionPro(funcion));
        try {
          return await valor.apply(objetivo, args);
        } catch (e) {
          const claro = mensajeDeLimite(e instanceof Error ? e.message : String(e));
          throw claro ? new Error(claro) : e;
        }
      };
    },
  }) as T & { plan: () => Promise<Plan> };
}
