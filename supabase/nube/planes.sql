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
