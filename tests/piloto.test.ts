// TAOS Nube · Piloto cerrado: prueba de Pro de 7 días (una por cuenta, sin cobro), avisos antes del límite y medición
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Client } from "pg";
import type { SupabaseClient } from "@supabase/supabase-js";
import { conPlan } from "../lib/candado";
import { iniciarPrueba, PRODUCTO_PRUEBA, respuestasDeSalida } from "../lib/piloto";
import { estadoDeUso } from "../lib/planes";
import { inicioDelMesMx } from "../lib/uso";

test("avisos ANTES de chocar: Gratis 90/100 y Pro 450/500 = «cerca»; topes chicos avisan cuando queda 1", () => {
  assert.equal(estadoDeUso("gratis", "movimientos_mes", 89).nivel, "ok");
  assert.deepEqual(estadoDeUso("gratis", "movimientos_mes", 90), { tope: 100, quedan: 10, nivel: "cerca" });
  assert.equal(estadoDeUso("gratis", "movimientos_mes", 100).nivel, "lleno");
  assert.equal(estadoDeUso("pro", "movimientos_mes", 449).nivel, "ok");
  assert.deepEqual(estadoDeUso("pro", "movimientos_mes", 450), { tope: 500, quedan: 50, nivel: "cerca" });
  assert.equal(estadoDeUso("gratis", "cuentas", 1).nivel, "ok");
  assert.equal(estadoDeUso("gratis", "cuentas", 2).nivel, "cerca");
  assert.equal(estadoDeUso("gratis", "tarjetas", 1).nivel, "lleno");
  assert.deepEqual(estadoDeUso("pro", "cuentas", 9), { tope: null, quedan: null, nivel: "ok" });
});

test("el mes de los límites empieza el día 1 a medianoche de CDMX", () => {
  assert.equal(inicioDelMesMx(new Date("2026-12-01T05:30:00Z")), "2026-11-01T00:00:00-06:00"); // todavía 30 nov en CDMX
  assert.equal(inicioDelMesMx(new Date("2026-12-01T06:30:00Z")), "2026-12-01T00:00:00-06:00");
});

test("formulario de salida: 3 respuestas, recortadas a 500 caracteres", () => {
  const f = new FormData();
  f.set("por_que", "  muy caro  ");
  f.set("falto", "x".repeat(900));
  assert.deepEqual(respuestasDeSalida(f), { por_que: "muy caro", falto: "x".repeat(500), gusto: "" });
});

test("al topar un límite (o una función Pro) en Gratis, se avisa para medir el piloto", async () => {
  const topes: string[] = [];
  const repo = {
    async crearCuenta() { throw new Error("Error de base de datos: TAOS_LIMITE:cuentas"); },
    async crearPrestamo() {},
    async cuentas() { return []; },
  };
  const r = conPlan(repo, async () => null, undefined, (x) => void topes.push(x));
  await assert.rejects(r.crearCuenta(), /Llegaste al límite/);
  await assert.rejects(r.crearPrestamo(), /🔒 Pro/);
  await r.cuentas();
  assert.deepEqual(topes, ["cuentas", "prestamos"]);
});

function adminFalso(codigo: string | null) {
  const anotado: { tabla: string; fila: Record<string, unknown> }[] = [];
  const db = {
    from: (tabla: string) => ({
      insert: async (fila: Record<string, unknown>) => {
        anotado.push({ tabla, fila });
        return { error: tabla === "suscripciones" && codigo ? { code: codigo, message: "x" } : null };
      },
    }),
  } as unknown as SupabaseClient;
  return { db, anotado };
}

test("prueba de 7 días: crea la suscripción de prueba (sin cobro) y la registra; la segunda vez, no", async () => {
  const antes = process.env.TAOS_MODO;
  process.env.TAOS_MODO = "nube";
  try {
    const ok = adminFalso(null);
    const r = await iniciarPrueba(ok.db, "u-1", Date.parse("2026-12-02T12:00:00Z"));
    assert.deepEqual(r, { ok: true, vence: "2026-12-09T12:00:00.000Z" });
    const sus = ok.anotado.find((a) => a.tabla === "suscripciones")!.fila;
    assert.equal(sus.producto, PRODUCTO_PRUEBA);
    assert.equal(sus.estado, "cancelada");
    assert.equal(sus.renovacion_automatica, false);
    assert.equal(sus.prueba_gratis, true);
    assert.deepEqual(ok.anotado.find((a) => a.tabla === "piloto_eventos")!.fila, { cuenta: "u-1", app: "finanzas", evento: "prueba_inicio", detalle: { vence: r.ok ? r.vence : "" } });
    const otra = adminFalso("23505");
    const segunda = await iniciarPrueba(otra.db, "u-1");
    assert.equal(segunda.ok, false);
    assert.match(segunda.ok ? "" : segunda.mensaje, /Ya usaste tu prueba/);
    assert.equal(otra.anotado.filter((a) => a.tabla === "piloto_eventos").length, 0);
  } finally {
    process.env.TAOS_MODO = antes;
  }
});

// ---------- Con Postgres real ----------
const PG = process.env.TAOS_PG_URL;
const A = "aaaaaaaa-0000-4000-8000-00000000000a";
test("Postgres: la prueba vale como Pro 7 días y luego regresa sola a Gratis; una por cuenta; la medición solo la escribe el servidor", { skip: PG ? false : "sin TAOS_PG_URL" }, async () => {
  const admin = new Client({ connectionString: PG });
  await admin.connect();
  const nombre = `taos_piloto_${process.pid}_${Date.now()}`;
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
      insert into auth.users values ('${A}', 'a@demo.mx');`);
    await db.query(readFileSync("supabase/instalar.sql", "utf8"));
    await db.query(readFileSync("supabase/nube/planes.sql", "utf8"));
    await db.query(readFileSync("supabase/nube/piloto.sql", "utf8"));
    await db.query(readFileSync("supabase/nube/piloto.sql", "utf8")); // se puede correr dos veces
    const prueba = (vence: string) =>
      db.query(`insert into public.suscripciones (user_id, estado, producto, token_huella, token_compra, vence, renovacion_automatica, prueba_gratis)
        values ($1::uuid, 'cancelada', '${PRODUCTO_PRUEBA}', 'prueba-' || $1::text, 'prueba-sin-cobro', $2, false, true)`, [A, vence]);
    const esPro = async () => (await db.query(`select public.taos_es_pro($1) p`, [A])).rows[0].p;
    assert.equal(await esPro(), false);
    await prueba(new Date(Date.now() + 7 * 864e5).toISOString());
    assert.equal(await esPro(), true);
    await assert.rejects(prueba(new Date(Date.now() + 7 * 864e5).toISOString()), /duplicate key/); // una por cuenta
    await db.query(`update public.suscripciones set vence = now() - interval '1 minute' where user_id = $1`, [A]);
    assert.equal(await esPro(), false); // venció: Gratis, sin borrar nada
    // Medición: el servidor escribe; la actividad y el mismo límite, una vez al día
    await db.query(`set role service_role`);
    const ev = (evento: string, detalle = "{}") => db.query(`insert into public.piloto_eventos (cuenta, app, evento, detalle) values ($1, 'finanzas', $2, $3::jsonb)`, [A, evento, detalle]);
    await ev("actividad");
    await assert.rejects(ev("actividad"), /duplicate key/);
    await ev("limite", '{"recurso":"cuentas"}');
    await ev("limite", '{"recurso":"tarjetas"}');
    await assert.rejects(ev("limite", '{"recurso":"cuentas"}'), /duplicate key/);
    await ev("borrado");
    await ev("borrado");
    await db.query(`reset role`);
    // La app (anon/authenticated) no puede leer ni escribir la medición
    for (const rol of ["anon", "authenticated"]) {
      await db.query(`set role ${rol}`);
      await assert.rejects(db.query(`select * from public.piloto_eventos`), /permission denied/);
      await assert.rejects(db.query(`insert into public.piloto_eventos (cuenta, app, evento) values ('${A}', 'finanzas', 'actividad')`), /permission denied/);
      await db.query(`reset role`);
    }
    // Borrar la cuenta no borra el registro de que se fue (sin datos suyos)
    await db.query(`delete from auth.users where id = $1`, [A]);
    assert.equal((await db.query(`select count(*)::int n from public.piloto_eventos where cuenta = $1 and evento = 'borrado'`, [A])).rows[0].n, 2);
  } finally {
    await db.end();
    await admin.query(`drop database if exists ${nombre} with (force)`);
    await admin.end();
  }
});
