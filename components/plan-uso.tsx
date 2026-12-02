// TAOS Nube · Tu plan: cuánto llevas de cada límite (con aviso ANTES de chocar) y la prueba de Pro de 7 días.
// Fuera de Nube (tu versión propia y la demostración) no aparece: ahí todo está incluido.
import Link from "next/link";
import { BotonPrueba } from "@/components/boton-prueba";
import { Suscribirme } from "@/components/suscribirme";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { esNube } from "@/lib/modo";
import { esPiloto, pruebaDisponible } from "@/lib/piloto";
import { estadoDeUso, LIMITES, NOMBRE_RECURSO, type NivelUso, type Plan, type Recurso } from "@/lib/planes";
import { planActual } from "@/lib/sesion";
import { clienteAdmin } from "@/lib/supabase/admin";
import { supabaseConfigurado } from "@/lib/supabase/config";
import { clienteServidor } from "@/lib/supabase/servidor";
import { usoFinanzas } from "@/lib/uso";
import { cn } from "@/lib/utils";

type Fila = { recurso: Recurso; usados: number; tope: number | null; quedan: number | null; nivel: NivelUso };

async function datos(): Promise<{ plan: Plan; filas: Fila[]; prueba: boolean } | null> {
  if (!esNube() || !supabaseConfigurado()) return null;
  const db = await clienteServidor();
  const { data } = await db.auth.getClaims();
  const usuario = data?.claims?.sub;
  if (typeof usuario !== "string") return null;
  const [plan, uso] = await Promise.all([planActual(), usoFinanzas(db, usuario)]);
  const filas = (Object.keys(LIMITES.gratis) as Recurso[]).map((r) => ({ recurso: r, usados: uso[r], ...estadoDeUso(plan, r, uso[r]) }));
  const prueba = plan === "gratis" && (await pruebaDisponible(clienteAdmin(), usuario));
  return { plan, filas, prueba };
}

const frase = (f: Fila) => {
  const [uno, varios] = NOMBRE_RECURSO[f.recurso];
  if (f.tope === null) return `${f.usados} ${f.usados === 1 ? uno : varios} · sin límite`;
  return `${f.usados} de ${f.tope} ${f.tope === 1 ? uno : varios}${f.nivel === "lleno" ? " · llegaste al límite" : f.nivel === "cerca" ? ` · te ${f.quedan === 1 ? "queda" : "quedan"} ${f.quedan}` : ""}`;
};

function Ofertas({ prueba }: { prueba: boolean }) {
  if (prueba) return <BotonPrueba />;
  if (esPiloto()) return <p className="text-xs text-muted-foreground">Durante el piloto no se cobra nada. Ya usaste tu prueba de Pro.</p>;
  return <Suscribirme />;
}

// Tarjeta completa (Ajustes)
export async function TuPlan() {
  const d = await datos();
  if (!d) return null;
  return (
    <Card id="plan" className="scroll-mt-24">
      <CardTitle className="mb-1">Tu plan: {d.plan === "pro" ? "Pro" : "Gratis"}</CardTitle>
      <ul className="mb-3 grid gap-1 text-sm">
        {d.filas.map((f) => (
          <li key={f.recurso} className={cn(f.nivel === "lleno" && "text-destructive", f.nivel === "cerca" && "text-primary")}>
            {frase(f)}
          </li>
        ))}
      </ul>
      {d.plan === "gratis" && <Ofertas prueba={d.prueba} />}
    </Card>
  );
}

// Aviso arriba de la app, solo cuando ya casi llegas o ya llegaste a un límite
export async function AvisoUso() {
  const d = await datos();
  const cerca = d?.filas.filter((f) => f.nivel !== "ok") ?? [];
  if (!d || !cerca.length) return null;
  return (
    <Card className="mb-4 border-primary/60">
      <CardDescription className="mb-2 text-foreground">{cerca.map(frase).join(" · ")}</CardDescription>
      {d.plan === "gratis" ? <Ofertas prueba={d.prueba} /> : <p className="text-xs text-muted-foreground">El límite de Pro se reinicia el día 1.</p>}
      <Link href="/ajustes#plan" className="mt-2 block text-sm text-primary">
        Ver mi plan
      </Link>
    </Card>
  );
}
