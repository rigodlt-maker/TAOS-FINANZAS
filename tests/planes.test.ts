// TAOS Nube · Planes Gratis y Pro: reglas puras y, con TAOS_PG_URL, los límites reales en Postgres (supabase/nube/planes.sql)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Client } from "pg";
import { inicioHistorial, LIMITES, mensajeDeLimite, planDe } from "../lib/planes";

const AHORA = Date.parse("2026-11-28T12:00:00Z");
const PLANES_SQL = readFileSync("supabase/nube/planes.sql", "utf8");

test("plan: Pro con activa, en gracia o cancelada todavía pagada; todo lo demás, Gratis", () => {
  assert.equal(planDe(null, AHORA), "gratis");
  assert.equal(planDe({ estado: "activa", vence: null }, AHORA), "pro");
  assert.equal(planDe({ estado: "gracia", vence: null }, AHORA), "pro");
  assert.equal(planDe({ estado: "cancelada", vence: "2026-12-01T00:00:00Z" }, AHORA), "pro");
  assert.equal(planDe({ estado: "cancelada", vence: "2026-11-01T00:00:00Z" }, AHORA), "gratis");
  for (const estado of ["retenida", "pausada", "vencida", "pendiente"] as const) assert.equal(planDe({ estado, vence: null }, AHORA), "gratis");
});

test("los números de la app son los mismos que hace cumplir la base de datos", () => {
  const tope = (recurso: string, pro: boolean) => {
    const linea = PLANES_SQL.split("\n").find((l) => l.includes(`when '${recurso}' then`))!;
    const [, siPro, siGratis] = /case when pro then (\w+) else (\w+) end/.exec(linea)!;
    const v = pro ? siPro : siGratis;
    return v === "null" ? null : Number(v);
  };
  for (const [recurso, gratis] of Object.entries(LIMITES.gratis)) {
    assert.equal(tope(recurso, false), gratis, `gratis ${recurso}`);
    assert.equal(tope(recurso, true), LIMITES.pro[recurso as keyof typeof LIMITES.pro], `pro ${recurso}`);
  }
});

test("historial: Gratis ve los últimos 3 meses (este y los 2 anteriores); Pro, todo", () => {
  assert.equal(inicioHistorial("gratis", "2026-11-28"), "2026-09-01");
  assert.equal(inicioHistorial("gratis", "2026-01-15"), "2025-11-01");
  assert.equal(inicioHistorial("pro", "2026-11-28"), null);
});

test("aviso de la base de datos → palabras sencillas (y nada que no sea un aviso de límite)", () => {
  assert.match(mensajeDeLimite("ERROR: TAOS_LIMITE:tarjetas")!, /1 tarjeta de crédito/);
  assert.match(mensajeDeLimite("TAOS_SOLO_LECTURA:cuentas")!, /Esta cuenta quedó fuera del plan Gratis/);
  assert.equal(mensajeDeLimite("duplicate key value"), null);
});

// ---------- Con Postgres real ----------
const PG = process.env.TAOS_PG_URL;
const A = "aaaaaaaa-0000-4000-8000-00000000000a";
const B = "bbbbbbbb-0000-4000-8000-00000000000b";
test("Postgres: Gratis topa en 3 cuentas, 1 tarjeta y 100 movimientos al mes; Pro no; al dejar de pagar, lo de más queda en solo lectura", { skip: PG ? false : "sin TAOS_PG_URL" }, async () => {
  const admin = new Client({ connectionString: PG });
  await admin.connect();
  const nombre = `taos_planes_${process.pid}_${Date.now()}`;
  await admin.query(`create database ${nombre}`);
  const db = new Client({ connectionString: PG!.replace(/\/[^/]*$/, `/${nombre}`) });
  await db.connect();
  try {
    await db.query(`create schema auth; create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
      do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
      do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
      create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (id serial primary key, bucket_id text, name text, owner uuid);
      create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
      insert into auth.users values ('${A}', 'a@demo.mx'), ('${B}', 'b@demo.mx');`);
    await db.query(readFileSync("supabase/instalar.sql", "utf8"));
    await db.query(PLANES_SQL);
    await db.query(PLANES_SQL); // se puede correr dos veces
    const cuenta = (u: string, tipo: string, n: string) => db.query(`insert into public.accounts (user_id, nombre, tipo) values ($1, $2, $3) returning id`, [u, n, tipo]);
    // A es Gratis
    for (const n of ["Débito", "Efectivo", "Ahorro"]) await cuenta(A, n === "Efectivo" ? "efectivo" : n === "Ahorro" ? "ahorro" : "debito", n);
    await assert.rejects(cuenta(A, "debito", "Cuarta"), /TAOS_LIMITE:cuentas/);
    await cuenta(A, "credito", "Nu");
    await assert.rejects(cuenta(A, "credito", "Amex"), /TAOS_LIMITE:tarjetas/);
    await db.query(`insert into public.accounts (user_id, nombre, tipo, es_ejemplo) values ($1, 'Ejemplo', 'debito', true)`, [A]); // el ejemplo no cuenta
    // 100 movimientos al mes en Gratis (de una sola vez: todo o nada)
    const cta = (await db.query(`select id from public.accounts where user_id = $1 and nombre = 'Débito'`, [A])).rows[0].id;
    const mov = (n: number) => db.query(`insert into public.transactions (user_id, account_id, fecha, descripcion_original, monto, tipo, hash_unico)
      select $1, $2, current_date, 'Prueba ' || g, 10, 'gasto', md5(random()::text || g) from generate_series(1, $3) g`, [A, cta, n]);
    await mov(100);
    await assert.rejects(mov(1), /TAOS_LIMITE:movimientos_mes/);
    await assert.rejects(mov(5), /TAOS_LIMITE:movimientos_mes/);
    assert.equal((await db.query(`select count(*)::int n from public.transactions where user_id = $1`, [A])).rows[0].n, 100);
    // A se vuelve Pro: sin límite de cuentas, 500 movimientos
    await db.query(`insert into public.suscripciones (user_id, estado, producto, token_huella, token_compra, vence) values ($1, 'activa', 'taos_mensual', 'h-a', 't-a', now() + interval '30 days')`, [A]);
    await cuenta(A, "debito", "Cuarta");
    await cuenta(A, "credito", "Amex");
    await mov(400);
    await assert.rejects(mov(1), /TAOS_LIMITE:movimientos_mes/);
    // Deja de pagar: nada se borra; las cuentas más antiguas se editan, la de más queda en solo lectura
    await db.query(`update public.suscripciones set estado = 'vencida' where user_id = $1`, [A]);
    assert.equal((await db.query(`select count(*)::int n from public.accounts where user_id = $1 and not es_ejemplo`, [A])).rows[0].n, 6);
    await db.query(`update public.accounts set nombre = 'Débito BBVA' where user_id = $1 and nombre = 'Débito'`, [A]);
    await assert.rejects(db.query(`update public.accounts set nombre = 'Cuarta 2' where user_id = $1 and nombre = 'Cuarta'`, [A]), /TAOS_SOLO_LECTURA:cuentas/);
    await assert.rejects(db.query(`update public.accounts set nombre = 'Amex 2' where user_id = $1 and nombre = 'Amex'`, [A]), /TAOS_SOLO_LECTURA:tarjetas/);
    await db.query(`delete from public.accounts where user_id = $1 and nombre = 'Cuarta'`, [A]); // borrar siempre se puede
    // B (Gratis) no se ve afectada por lo de A
    await cuenta(B, "debito", "B1");
    // Nadie puede preguntar directo si otra persona es Pro
    const p = await db.query(`select has_function_privilege('authenticated', 'public.taos_es_pro(uuid)', 'execute') ok`);
    assert.equal(p.rows[0].ok, false);
  } finally {
    await db.end();
    await admin.query(`drop database if exists ${nombre} with (force)`);
    await admin.end();
  }
});
