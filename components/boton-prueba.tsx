"use client";
// TAOS Nube · «Probar Pro 7 días»: sin tarjeta ni cobro, una vez por cuenta; al terminar regresas a Gratis sin perder nada
import { useState, useTransition } from "react";
import { empezarPrueba } from "@/lib/piloto-acciones";

export function BotonPrueba() {
  const [mensaje, setMensaje] = useState<{ ok: boolean; mensaje: string } | null>(null);
  const [pendiente, iniciar] = useTransition();
  return (
    <div className="grid gap-2">
      <button
        type="button"
        disabled={pendiente || !!mensaje?.ok}
        onClick={() =>
          iniciar(async () => {
            const r = await empezarPrueba();
            setMensaje(r);
            if (r.ok) setTimeout(() => location.reload(), 1500);
          })
        }
        className="min-h-12 rounded-xl bg-primary font-semibold text-primary-foreground disabled:opacity-60"
      >
        {pendiente ? "Activando…" : "Probar Pro 7 días gratis"}
      </button>
      <p className="text-xs text-muted-foreground">Sin tarjeta y sin cobro. Al terminar regresas a Gratis y no se borra nada.</p>
      {mensaje && <p className={mensaje.ok ? "text-sm text-primary" : "text-sm text-destructive"}>{mensaje.mensaje}</p>}
    </div>
  );
}
