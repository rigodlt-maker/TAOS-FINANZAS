// TAOS Nube · Candado 🔒 Pro en pantalla: dice en una frase qué incluye Pro y ofrece la prueba de 7 días.
// Fuera de Nube (tu versión propia y la demostración) todo está incluido y esto no se muestra.
import { Suscribirme } from "@/components/suscribirme";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { FUNCIONES_PRO, type FuncionPro } from "@/lib/planes";
import { planActual } from "@/lib/sesion";

function TarjetaPro({ funcion, detalle }: { funcion: FuncionPro; detalle?: string }) {
  return (
    <Card className="border-primary/60">
      <CardTitle className="text-base">🔒 Pro · {FUNCIONES_PRO[funcion]}</CardTitle>
      <CardDescription className="mt-1 mb-3">{detalle ?? "Es parte de TAOS Pro. Pruébalo 7 días gratis o suscríbete para usarlo."}</CardDescription>
      <Suscribirme />
    </Card>
  );
}

// Toda la pantalla es de Pro: en Gratis se muestra el candado en lugar del contenido
export async function SoloPro({ funcion, children }: { funcion: FuncionPro; children: React.ReactNode }) {
  return (await planActual()) === "pro" ? <>{children}</> : <TarjetaPro funcion={funcion} />;
}

// La pantalla se ve (por ejemplo, lo que guardaste cuando eras Pro), pero crear o cambiar es de Pro
export async function AvisoPro({ funcion }: { funcion: FuncionPro }) {
  if ((await planActual()) === "pro") return null;
  return <TarjetaPro funcion={funcion} detalle="Con el plan Gratis puedes ver y borrar lo que ya tienes. Para agregar o cambiar, prueba Pro 7 días gratis." />;
}
