-- TAOS Nube · Informe del piloto cerrado (solo lectura). Pegar en Supabase › SQL Editor › Run.
-- No muestra correos: cada persona aparece con los primeros 8 caracteres de su id.

-- 1) Por persona: alta, confirmación, último acceso, primer límite, prueba, actividad y baja
with altas as (
  select id, created_at alta, email_confirmed_at confirmada, last_sign_in_at ultimo_acceso from auth.users
),
cuentas as (
  select id from altas
  union select distinct cuenta from public.piloto_eventos   -- incluye a quien ya borró su cuenta
),
ev as (
  select cuenta,
    min(creado) filter (where evento = 'limite') primer_limite,
    (array_agg(app || ':' || (detalle->>'recurso') order by creado) filter (where evento = 'limite'))[1] cual_limite,
    min(creado) filter (where evento = 'prueba_inicio') prueba_inicio,
    max(dia) filter (where evento = 'actividad') ultima_actividad,
    count(distinct dia) filter (where evento = 'actividad') dias_activos,
    min(creado) filter (where evento = 'borrado') borrado
  from public.piloto_eventos group by cuenta
)
select left(c.id::text, 8) cuenta, a.alta, a.confirmada, a.ultimo_acceso,
  e.primer_limite, e.cual_limite,
  e.prueba_inicio, s.vence prueba_fin, (s.vence < now()) prueba_terminada, s.producto,
  e.ultima_actividad, e.dias_activos, e.borrado
from cuentas c
left join altas a on a.id = c.id
left join ev e on e.cuenta = c.id
left join public.suscripciones s on s.user_id = c.id
order by a.alta nulls last;

-- 2) Embudo del piloto: altas → primer límite → probaron Pro 7 días → se fueron
select
  (select count(*) from auth.users) altas,
  (select count(*) from auth.users where email_confirmed_at is not null) confirmadas,
  (select count(distinct cuenta) from public.piloto_eventos where evento = 'limite') llegaron_a_un_limite,
  (select count(distinct cuenta) from public.piloto_eventos where evento = 'prueba_inicio') probaron_pro,
  (select count(distinct cuenta) from public.piloto_eventos where evento = 'borrado') borraron_su_cuenta,
  (select count(*) from public.piloto_eventos where evento = 'salida') respuestas_de_salida;

-- 3) Motivos de salida (las 3 preguntas)
select left(cuenta::text, 8) cuenta, creado, detalle->>'por_que' por_que, detalle->>'falto' que_falto, detalle->>'gusto' que_gusto
from public.piloto_eventos where evento = 'salida' order by creado;
