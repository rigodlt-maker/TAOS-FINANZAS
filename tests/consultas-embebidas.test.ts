// Nube F1 agregó, junto a cada llave foránea, otra de dos columnas (columna, user_id). Con DOS relaciones entre las
// mismas tablas, Supabase ya no sabe cuál usar al pedir «tabla(columnas)» dentro de un select y la consulta falla
// (en Cerebro tiraba la página de inicio: error #441). Regla: toda tabla incluida en un select dice qué llave usa
// («tabla!llave(...)»), y esa llave existe en el SQL de instalación.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const archivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
// Finanzas trae el SQL de Nube con las 4 apps (ahí está document_facts, que es de Cerebro)
const SQL = readFileSync(existsSync("supabase/nube/instalar-nube.sql") ? "supabase/nube/instalar-nube.sql" : "supabase/instalar.sql", "utf8");

test("toda tabla incluida en un select dice qué llave foránea usa, y esa llave existe", () => {
  const sinLlave: string[] = [];
  const llaves = new Set<string>();
  for (const f of [...archivos("lib"), ...archivos("app")]) {
    const s = readFileSync(f, "utf8");
    const selects = [...s.matchAll(/\.select\(\s*(["'`])([^"'`]*)\1/g)].map((m) => m[2]);
    const constantes = [...s.matchAll(/const\s+COLUMNAS\w*\s*=\s*(["'`])([^"'`]*)\1/g)].map((m) => m[2]);
    for (const sel of [...selects, ...constantes])
      for (const m of sel.matchAll(/\b([a-z_]+)(!([a-z_]+))?\(/g)) {
        if (["count", "sum", "avg", "min", "max"].includes(m[1])) continue;
        if (!m[3]) sinLlave.push(`${f}: ${m[1]}(…)`);
        else llaves.add(`${m[3]}`);
      }
  }
  assert.deepEqual(sinLlave, []);
  // La llave de una sola columna se llama <tabla>_<columna>_fkey (Postgres): revisa que esa tabla y columna existan
  for (const llave of llaves) {
    const partes = llave.replace(/_fkey$/, "").split("_");
    const existe = partes.some((_, k) => {
      const tabla = partes.slice(0, k + 1).join("_");
      const columna = partes.slice(k + 1).join("_");
      const def = SQL.match(new RegExp(`create table public\\.${tabla} \\(([\\s\\S]*?)\\n\\);`));
      return !!columna && !!def && new RegExp(`\\n\\s*${columna} uuid[^\\n]*references public\\.`).test(def[1]);
    });
    assert.ok(existe, `no existe la llave ${llave}`);
  }
});
