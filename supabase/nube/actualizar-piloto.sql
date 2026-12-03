-- TAOS Nube · Actualización para el piloto cerrado: planes Gratis/Pro (Administrador y Segundo Cerebro) y medición.
-- Pégalo en Supabase › SQL Editor del proyecto TAOS Nube y toca Run. Se puede correr más de una vez. No borra datos.
-- Generado con: node scripts/nube-sql.cjs (no editar a mano)

-- ################ Planes Gratis y Pro (solo TAOS Nube) ################
-- TAOS Nube · Planes Gratis y Pro (freemium aprobado por Rigo). SOLO para el servidor de TAOS Nube: no va en el SQL de
-- tu versión propia (Hotmart), donde no hay límites.
-- Se puede correr las veces que haga falta (Supabase › SQL Editor › Run). No borra ni cambia datos.
--
-- La base de datos es quien hace cumplir los límites con números (así dos guardados al mismo tiempo no se brincan el
-- tope, y vale igual para la app y para los procesos automáticos). La app solo traduce el aviso a palabras sencillas.
-- Pro = suscripción activa, en periodo de gracia o cancelada pero todavía pagada. Todo lo demás = Gratis.
-- Al dejar de pagar no se borra nada: lo que pasa del límite queda en solo lectura (se editan los más antiguos).

-- ¿Esta persona es Pro? (solo la usan los triggers; nadie la puede llamar directamente)
create or replace function public.taos_es_pro(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.suscripciones s
    where s.user_id = uid and (s.estado in ('activa', 'gracia') or (s.estado = 'cancelada' and s.vence > now()))
  );
$$;
revoke all on function public.taos_es_pro(uuid) from public, anon, authenticated;

-- Límites del plan Gratis (null = sin límite) y del Pro
create or replace function public.taos_tope(recurso text, pro boolean) returns int
language sql immutable set search_path = public as $$
  select case recurso
    when 'cuentas' then case when pro then null else 3 end           -- débito, efectivo y ahorro
    when 'tarjetas' then case when pro then null else 1 end          -- tarjetas de crédito
    when 'movimientos_mes' then case when pro then 500 else 100 end  -- movimientos registrados en el mes (hora de CDMX)
  end;
$$;
revoke all on function public.taos_tope(text, boolean) from public, anon, authenticated;

-- ---------- Administrador Tao: cuentas y tarjetas ----------
create or replace function public.taos_tope_cuentas() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  recurso text := case when new.tipo = 'credito' then 'tarjetas' else 'cuentas' end;
  tope int;
  antes int;
begin
  -- Si la fila no es de quien tiene la sesión, no se revisa nada aquí: la regla «Solo el dueño» la rechaza después
  -- (así un límite nunca deja ver datos de otra persona). Con la llave secreta auth.uid() es null y sí se revisa.
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then return new; end if;
  if new.es_ejemplo then return new; end if;
  -- Un candado por persona: dos altas al mismo tiempo esperan su turno
  perform pg_advisory_xact_lock(hashtextextended('taos-cuentas:' || new.user_id::text, 0));
  tope := public.taos_tope(recurso, public.taos_es_pro(new.user_id));
  if tope is null then return new; end if;
  if tg_op = 'INSERT' or (old.tipo = 'credito') <> (new.tipo = 'credito') then
    select count(*) into antes from public.accounts a
      where a.user_id = new.user_id and not a.es_ejemplo and (a.tipo = 'credito') = (new.tipo = 'credito')
        and (tg_op = 'INSERT' or a.id <> new.id);
    if antes >= tope then raise exception 'TAOS_LIMITE:%', recurso using errcode = 'P0001'; end if;
  else
    -- Cambiar una cuenta que quedó fuera del límite (por ejemplo, al dejar de pagar): solo lectura
    select count(*) into antes from public.accounts a
      where a.user_id = new.user_id and not a.es_ejemplo and (a.tipo = 'credito') = (old.tipo = 'credito')
        and (a.created_at, a.id) < (old.created_at, old.id);
    if antes >= tope then raise exception 'TAOS_SOLO_LECTURA:%', recurso using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
revoke all on function public.taos_tope_cuentas() from public, anon, authenticated;
drop trigger if exists taos_tope_cuentas on public.accounts;
create trigger taos_tope_cuentas before insert or update on public.accounts
  for each row execute function public.taos_tope_cuentas();

-- ---------- Administrador Tao: movimientos registrados en el mes ----------
-- Cuenta lo que se REGISTRA en el mes (created_at, hora de CDMX), no la fecha del gasto: así importar meses viejos
-- también cuenta. Los movimientos de las cuentas de ejemplo no cuentan.
create or replace function public.taos_tope_movimientos() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  tope int;
  usados int;
  inicio timestamptz := date_trunc('month', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City';
begin
  -- Si la fila no es de quien tiene la sesión, no se revisa nada aquí: la regla «Solo el dueño» la rechaza después
  -- (así un límite nunca deja ver datos de otra persona). Con la llave secreta auth.uid() es null y sí se revisa.
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then return new; end if;
  -- Los movimientos de las cuentas de ejemplo no cuentan
  if exists (select 1 from public.accounts a where a.id = new.account_id and a.es_ejemplo) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('taos-movimientos:' || new.user_id::text, 0));
  tope := public.taos_tope('movimientos_mes', public.taos_es_pro(new.user_id));
  select count(*) into usados from public.transactions t join public.accounts a on a.id = t.account_id
    where t.user_id = new.user_id and not a.es_ejemplo and t.created_at >= inicio;
  if usados >= tope then raise exception 'TAOS_LIMITE:movimientos_mes' using errcode = 'P0001'; end if;
  return new;
end $$;
revoke all on function public.taos_tope_movimientos() from public, anon, authenticated;
drop trigger if exists taos_tope_movimientos on public.transactions;
create trigger taos_tope_movimientos before insert on public.transactions
  for each row execute function public.taos_tope_movimientos();

-- ################ Planes Gratis y Pro de Segundo Cerebro (solo TAOS Nube) ################
-- TAOS Nube · Planes Gratis y Pro de Segundo Cerebro (freemium aprobado por Rigo). SOLO para el servidor de TAOS Nube.
-- Se puede correr las veces que haga falta. No borra ni cambia datos (solo agrega la columna «tipo» a las preguntas).
-- Gratis: 25 documentos, 50 notas, 5 preguntas abiertas a Tao al mes. Pro: 500 documentos, notas sin límite, 100 preguntas.
-- Las preguntas por tus datos (CURP, RFC, NSS…) NO cuentan. En los dos planes: una pregunta cada 5 segundos como máximo.
-- Al dejar de pagar no se borra nada: los documentos y notas de más se pueden ver y borrar, pero no cambiar.

-- ¿Es Pro? (la misma regla que Administrador Tao; se repite aquí para que este archivo funcione solo)
create or replace function public.taos_es_pro(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.suscripciones s
    where s.user_id = uid and (s.estado in ('activa', 'gracia') or (s.estado = 'cancelada' and s.vence > now()))
  );
$$;
revoke all on function public.taos_es_pro(uuid) from public, anon, authenticated;

create or replace function public.taos_tope_cerebro(recurso text, pro boolean) returns int
language sql immutable set search_path = public as $$
  select case recurso
    when 'documentos' then case when pro then 500 else 25 end
    when 'notas' then case when pro then null else 50 end
    when 'preguntas_mes' then case when pro then 100 else 5 end
  end;
$$;
revoke all on function public.taos_tope_cerebro(text, boolean) from public, anon, authenticated;

-- Las preguntas se marcan: «abierta» (cuenta para el límite) o «dato» (tus datos: no cuenta)
alter table public.questions add column if not exists tipo text not null default 'abierta';
do $$ begin
  alter table public.questions add constraint questions_tipo check (tipo in ('abierta', 'dato'));
exception when duplicate_object then null; end $$;

-- Documentos y notas: tope al crear; al dejar de pagar, lo de más queda en solo lectura (se editan los más antiguos)
create or replace function public.taos_tope_cerebro_filas() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  recurso text := case tg_table_name when 'documents' then 'documentos' else 'notas' end;
  tope int;
  antes int;
begin
  -- Si la fila no es de quien tiene la sesión, no se revisa nada aquí: la regla «Solo el dueño» la rechaza después
  -- (así un límite nunca deja ver datos de otra persona). Con la llave secreta auth.uid() es null y sí se revisa.
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('taos-' || recurso || ':' || new.user_id::text, 0));
  tope := public.taos_tope_cerebro(recurso, public.taos_es_pro(new.user_id));
  if tope is null then return new; end if;
  if tg_op = 'INSERT' then
    execute format('select count(*) from public.%I where user_id = $1', tg_table_name) into antes using new.user_id;
    if antes >= tope then raise exception 'TAOS_LIMITE:%', recurso using errcode = 'P0001'; end if;
  else
    execute format('select count(*) from public.%I where user_id = $1 and (created_at, id) < ($2, $3)', tg_table_name)
      into antes using new.user_id, old.created_at, old.id;
    if antes >= tope then raise exception 'TAOS_SOLO_LECTURA:%', recurso using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
revoke all on function public.taos_tope_cerebro_filas() from public, anon, authenticated;
drop trigger if exists taos_tope_documentos on public.documents;
create trigger taos_tope_documentos before insert or update on public.documents for each row execute function public.taos_tope_cerebro_filas();
drop trigger if exists taos_tope_notas on public.notes;
create trigger taos_tope_notas before insert or update on public.notes for each row execute function public.taos_tope_cerebro_filas();

-- Preguntas a Tao: anti-spam (las dos) y tope mensual (solo las abiertas; mes en hora de CDMX)
create or replace function public.taos_tope_preguntas() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  tope int;
  usados int;
  inicio timestamptz := date_trunc('month', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City';
begin
  -- Si la fila no es de quien tiene la sesión, no se revisa nada aquí: la regla «Solo el dueño» la rechaza después
  -- (así un límite nunca deja ver datos de otra persona). Con la llave secreta auth.uid() es null y sí se revisa.
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('taos-preguntas:' || new.user_id::text, 0));
  if exists (select 1 from public.questions q where q.user_id = new.user_id and q.created_at > now() - interval '5 seconds') then
    raise exception 'TAOS_ESPERA:preguntas' using errcode = 'P0001';
  end if;
  if new.tipo = 'dato' then return new; end if;
  tope := public.taos_tope_cerebro('preguntas_mes', public.taos_es_pro(new.user_id));
  select count(*) into usados from public.questions q where q.user_id = new.user_id and q.tipo = 'abierta' and q.created_at >= inicio;
  if usados >= tope then raise exception 'TAOS_LIMITE:preguntas_mes' using errcode = 'P0001'; end if;
  return new;
end $$;
revoke all on function public.taos_tope_preguntas() from public, anon, authenticated;
drop trigger if exists taos_tope_preguntas on public.questions;
create trigger taos_tope_preguntas before insert on public.questions for each row execute function public.taos_tope_preguntas();

-- ################ Piloto cerrado: medición mínima (solo TAOS Nube) ################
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
