-- TAOS Nube · Piloto cerrado (30 días): medición mínima en el servidor. SOLO para el servidor de TAOS Nube.
-- Se puede correr las veces que haga falta (Supabase › SQL Editor › Run). No borra ni cambia datos.
--
-- Qué se registra (sin correo ni nombre: solo el id interno de la cuenta):
--   limite        · la primera vez al día que alguien topa un límite de Gratis (app y cuál)
--   prueba_inicio · empezó la prueba de Pro de 7 días (el fin sale de suscripciones.vence)
--   actividad     · usó la app ese día (una vez al día por app)
--   borrado       · pidió borrar su cuenta
--   salida        · respuestas del formulario de salida (por qué te vas / qué te faltó / qué te gustó)
-- El alta y la confirmación del correo salen de auth.users; la prueba, de public.suscripciones.
-- «cuenta» NO es llave foránea a propósito: el registro de que alguien se fue sobrevive al borrado de su cuenta
-- (sin ningún dato suyo), para poder medir el abandono. Nadie lo puede leer desde la app: solo el servidor.
create table if not exists public.piloto_eventos (
  id bigint generated always as identity primary key,
  cuenta uuid not null,
  app text not null check (app in ('finanzas', 'fit', 'cerebro', 'panel')),
  evento text not null check (evento in ('limite', 'prueba_inicio', 'actividad', 'borrado', 'salida')),
  detalle jsonb not null default '{}'::jsonb check (octet_length(detalle::text) <= 4000),
  dia date not null default ((now() at time zone 'America/Mexico_City')::date),
  creado timestamptz not null default now()
);
-- Actividad y límites: como mucho uno al día por cuenta, app y (para límites) recurso
create unique index if not exists piloto_eventos_uno_al_dia on public.piloto_eventos
  (cuenta, app, evento, dia, (coalesce(detalle->>'recurso', '')))
  where evento in ('actividad', 'limite');
create index if not exists piloto_eventos_por_cuenta on public.piloto_eventos (cuenta, evento, creado);
alter table public.piloto_eventos enable row level security;
revoke all on public.piloto_eventos from public, anon, authenticated;
grant select, insert on public.piloto_eventos to service_role;
