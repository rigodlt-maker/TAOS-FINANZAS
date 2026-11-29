// TAOS Nube · Planes: sin suscripción eres Gratis y SÍ guardas (ya no hay «solo lectura»); las funciones Pro se rechazan
// con un mensaje claro y los avisos de límite de la base de datos se traducen a palabras sencillas.
import assert from "node:assert/strict";
import { test } from "node:test";
import { conPlan } from "../lib/candado";
import type { Suscripcion } from "../lib/suscripcion";

const AHORA = Date.parse("2026-11-28T12:00:00Z");
const ACTIVA: Suscripcion = { estado: "activa", vence: "2026-12-28T00:00:00Z" };

function repoFalso() {
  const llamadas: string[] = [];
  const repo = {
    modo: "supabase" as const,
    async cuentas() { llamadas.push("cuentas"); return [1, 2]; },
    async crearCuenta() { llamadas.push("crearCuenta"); },
    async crearPrestamo() { llamadas.push("crearPrestamo"); },
    async borrarPrestamo() { llamadas.push("borrarPrestamo"); },
    async crearCuentaDeMas() { throw new Error('Error de base de datos: TAOS_LIMITE:cuentas'); },
    async insertarMovimientos() { throw new Error('Error de base de datos: TAOS_LIMITE:movimientos_mes'); },
    async editarCuenta() { throw new Error('Error de base de datos: TAOS_SOLO_LECTURA:tarjetas'); },
    async otroError() { throw new Error("Error de base de datos: se cayó la red"); },
  };
  return { repo, llamadas };
}

test("Gratis guarda dentro de sus límites; lo Pro se rechaza con su candado; borrar siempre se puede", async () => {
  const g = repoFalso();
  const r = conPlan(g.repo, async () => null, () => AHORA);
  assert.equal(await r.plan(), "gratis");
  assert.deepEqual(await r.cuentas(), [1, 2]);
  assert.equal(r.modo, "supabase");
  await r.crearCuenta();
  await assert.rejects(r.crearPrestamo(), /🔒 Pro · Me deben/);
  await r.borrarPrestamo();
  assert.deepEqual(g.llamadas, ["cuentas", "crearCuenta", "borrarPrestamo"]);
});

test("Pro usa todo, con una sola consulta de la suscripción por petición", async () => {
  const p = repoFalso();
  let consultas = 0;
  const r = conPlan(p.repo, async () => (consultas++, ACTIVA), () => AHORA);
  await r.crearPrestamo();
  await r.crearCuenta();
  assert.equal(await r.plan(), "pro");
  assert.deepEqual(p.llamadas, ["crearPrestamo", "crearCuenta"]);
  assert.equal(consultas, 1);
});

test("vencida, pausada o retenida = Gratis (no solo lectura)", async () => {
  for (const estado of ["vencida", "pausada", "retenida", "pendiente"] as const) {
    const v = repoFalso();
    const r = conPlan(v.repo, async () => ({ estado, vence: null }), () => AHORA);
    assert.equal(await r.plan(), "gratis", estado);
    await r.crearCuenta();
    assert.deepEqual(v.llamadas, ["crearCuenta"]);
  }
});

test("los avisos de límite de la base de datos salen en palabras sencillas; otros errores pasan igual", async () => {
  const r = conPlan(repoFalso().repo, async () => null, () => AHORA);
  await assert.rejects(r.crearCuentaDeMas(), (e: Error) => /🔒 Llegaste al límite\. En Gratis tienes hasta 3 cuentas/.test(e.message) && !/TAOS_/.test(e.message));
  await assert.rejects(r.insertarMovimientos(), /hasta 100 movimientos al mes/);
  await assert.rejects(r.editarCuenta(), /Esta tarjeta quedó fuera del plan Gratis: la puedes ver y borrar/);
  await assert.rejects(r.otroError(), /se cayó la red/);
});

test("historial: en Gratis, movimientos() solo trae los últimos 3 meses; en Pro, lo que pidas", async () => {
  const pedidos: unknown[] = [];
  const repo = { async movimientos(f?: { desde?: string }) { pedidos.push(f); return []; } };
  await conPlan(repo, async () => null).movimientos({ desde: "2020-01-01" });
  await conPlan(repo, async () => null).movimientos();
  await conPlan(repo, async () => ACTIVA).movimientos({ desde: "2020-01-01" });
  const desde = (pedidos[0] as { desde: string }).desde;
  assert.ok(desde > "2020-01-01" && desde.endsWith("-01"), desde);
  assert.equal((pedidos[1] as { desde: string }).desde, desde);
  assert.equal((pedidos[2] as { desde: string }).desde, "2020-01-01");
});
