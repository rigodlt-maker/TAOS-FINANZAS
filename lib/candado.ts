// TAOS Nube · Planes (freemium). Ya NO hay «solo lectura» por no pagar: sin suscripción eres plan Gratis y guardas
// dentro de sus límites. Este envoltorio del repositorio de la sesión hace dos cosas:
//   1. Las funciones que son solo de Pro (METODOS_PRO en lib/planes.ts) se rechazan en Gratis con un mensaje claro.
//   2. Los límites con número (cuentas, tarjetas, movimientos al mes) los cuida la base de datos; si avisa
//      «TAOS_LIMITE…», aquí se traduce a palabras sencillas.
// Borrar siempre se puede. Descargar tus datos, borrar tu cuenta y los avisos automáticos no pasan por aquí.
import { hoyLocal } from "./formato";
import { inicioHistorial, mensajeDeLimite, mensajeFuncionPro, METODOS_PRO, planDe, type Plan } from "./planes";
import type { Suscripcion } from "./suscripcion";

// alTopar: se avisa (para medir el piloto) cuando alguien en Gratis topa un límite o una función de Pro
export function conPlan<T extends object>(
  repo: T,
  leerSuscripcion: () => Promise<Suscripcion | null>,
  ahora = () => Date.now(),
  alTopar: (recurso: string) => void | Promise<void> = () => {},
): T & { plan: () => Promise<Plan> } {
  let revision: Promise<Suscripcion | null> | null = null; // una sola consulta por petición
  const plan = async () => planDe(await (revision ??= leerSuscripcion().catch(() => null)), ahora());
  return new Proxy(repo, {
    get(objetivo, prop, receptor) {
      if (prop === "plan") return plan;
      const valor = Reflect.get(objetivo, prop, receptor);
      if (typeof valor !== "function" || typeof prop !== "string") return valor;
      const funcion = METODOS_PRO[prop];
      return async (...args: unknown[]) => {
        if (funcion && (await plan()) !== "pro") {
          await Promise.resolve(alTopar(funcion)).catch(() => {});
          throw new Error(mensajeFuncionPro(funcion));
        }
        // Gratis ve los últimos 3 meses de movimientos (Pro, todo). Lo de antes no se borra: vuelve a verse con Pro.
        if (prop === "movimientos") {
          const inicio = inicioHistorial(await plan(), hoyLocal());
          const filtro = { ...((args[0] as { desde?: string } | undefined) ?? {}) };
          if (inicio && (!filtro.desde || filtro.desde < inicio)) filtro.desde = inicio;
          args = [filtro, ...args.slice(1)];
        }
        try {
          return await valor.apply(objetivo, args);
        } catch (e) {
          const texto = e instanceof Error ? e.message : String(e);
          const claro = mensajeDeLimite(texto);
          const recurso = /TAOS_LIMITE:(\w+)/.exec(texto)?.[1];
          if (recurso) await Promise.resolve(alTopar(recurso)).catch(() => {});
          throw claro ? new Error(claro) : e;
        }
      };
    },
  }) as T & { plan: () => Promise<Plan> };
}
