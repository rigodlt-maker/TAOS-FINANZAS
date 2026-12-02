// TAOS Nube · Formulario de salida del piloto: 3 preguntas cortas (también sirve si solo quieres opinar)
import { redirect } from "next/navigation";
import { Titulo } from "@/components/taos/encabezado";
import { Card, CardDescription } from "@/components/ui/card";
import { esNube } from "@/lib/modo";
import { enviarSalida } from "@/lib/piloto-acciones";

export const dynamic = "force-dynamic";

const PREGUNTAS = [
  ["por_que", "¿Por qué te vas (o por qué dejarías de usar TAOS)?"],
  ["falto", "¿Qué te faltó?"],
  ["gusto", "¿Qué te gustó?"],
] as const;

export default async function Salida({ searchParams }: { searchParams: Promise<{ gracias?: string }> }) {
  if (!esNube()) redirect("/");
  const { gracias } = await searchParams;
  return (
    <div className="grid gap-4">
      <Titulo detalle="Tres preguntas, un minuto. Nos ayuda a mejorar TAOS; no se guarda tu correo con tus respuestas.">Antes de irte</Titulo>
      {gracias ? (
        <Card>
          <CardDescription>¡Gracias! Lo leemos todo. Si todavía quieres borrar tu cuenta, está en Ajustes › Tus datos.</CardDescription>
        </Card>
      ) : (
        <Card>
          <form action={enviarSalida} className="grid gap-4">
            {PREGUNTAS.map(([nombre, texto]) => (
              <label key={nombre} className="grid gap-1 text-sm">
                {texto}
                <textarea name={nombre} maxLength={500} rows={3} className="rounded-xl border bg-card p-3" />
              </label>
            ))}
            <button type="submit" className="min-h-12 rounded-xl bg-primary font-semibold text-primary-foreground">
              Enviar
            </button>
          </form>
        </Card>
      )}
    </div>
  );
}
