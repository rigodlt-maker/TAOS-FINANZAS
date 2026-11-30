// Sello de la versión original de TAOS.
// - `npm run sellar` (solo el autor): guarda en taos-sello.json la huella del código original.
// - Al publicar (`npm run build`) se compara la huella actual con el sello. Si el código cambió,
//   la app lo dice en una línea discreta de Ajustes (NEXT_PUBLIC_TAOS_MODIFICADA=1 en .env.production.local), útil para soporte.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const RAIZ = path.join(__dirname, "..");
const CARPETAS = ["app", "components", "lib", "public", "scripts", "supabase"];
// vercel.json NO entra: Vercel lo reescribe al construir (lo confirmó el registro del build, 29 nov 2026), y eso
// hacía que TODAS las copias dijeran «Versión modificada» sin que nadie cambiara nada.
const ARCHIVOS = ["proxy.ts", "next.config.ts", "package.json", "postcss.config.mjs", "tsconfig.json"];
const SELLO = path.join(RAIZ, "taos-sello.json");

function archivos() {
  const lista = [];
  const recorrer = (rel) => {
    const abs = path.join(RAIZ, rel);
    if (!fs.existsSync(abs)) return;
    if (fs.statSync(abs).isDirectory()) {
      for (const n of fs.readdirSync(abs).sort()) if (n !== "node_modules" && !n.startsWith(".")) recorrer(path.posix.join(rel, n));
    } else lista.push(rel);
  };
  for (const c of [...CARPETAS, ...ARCHIVOS]) recorrer(c);
  return lista.sort();
}

// Huella de todo el código: no cambia por saltos de línea de Windows ni por el orden de lectura
function contenido(rel) {
  let datos = fs.readFileSync(path.join(RAIZ, rel));
  if (!rel.match(/\.(png|jpg|jpeg|webp|ico|gif)$/i)) datos = Buffer.from(datos.toString("utf8").replace(/\r\n/g, "\n"));
  return datos;
}

function huella() {
  const h = crypto.createHash("sha256");
  for (const rel of archivos()) h.update(rel + "\0").update(contenido(rel)).update("\0");
  return h.digest("hex");
}

// Huella corta de cada archivo: si el sello no coincide, el registro del build dice QUÉ archivos son distintos
function porArchivo() {
  return Object.fromEntries(archivos().map((rel) => [rel, crypto.createHash("sha256").update(contenido(rel)).digest("hex").slice(0, 12)]));
}

function diferencias(sello) {
  if (!sello || !sello.archivos) return ["(el sello no trae la lista de archivos)"];
  const ahora = porArchivo();
  const out = [];
  for (const [rel, h] of Object.entries(ahora)) if (!(rel in sello.archivos)) out.push(`+ ${rel} (no estaba al sellar)`);
    else if (sello.archivos[rel] !== h) out.push(`~ ${rel} (cambió)`);
  for (const rel of Object.keys(sello.archivos)) if (!(rel in ahora)) out.push(`- ${rel} (falta)`);
  return out;
}

function revisar() {
  let sello = null;
  try {
    sello = JSON.parse(fs.readFileSync(SELLO, "utf8"));
  } catch {}
  const modificada = !sello || sello.huella !== huella();
  fs.writeFileSync(path.join(RAIZ, ".env.production.local"), `NEXT_PUBLIC_TAOS_MODIFICADA=${modificada ? 1 : 0}\n`);
  console.log(modificada ? "⚠️  TAOS: el código no coincide con la versión original; en Ajustes saldrá «Versión modificada»." : "✓ TAOS: versión original.");
  if (modificada) {
    const d = diferencias(sello);
    console.log(`TAOS: ${archivos().length} archivos revisados; diferencias (${d.length}):`);
    for (const linea of d.slice(0, 25)) console.log("   " + linea);
  }
  return modificada;
}

if (require.main === module) {
  if (process.argv[2] === "sellar") {
    const actual = JSON.parse(fs.existsSync(SELLO) ? fs.readFileSync(SELLO, "utf8") : "{}");
    fs.writeFileSync(SELLO, JSON.stringify({ ...actual, huella: huella(), fecha: new Date().toISOString().slice(0, 10), archivos: porArchivo() }, null, 2) + "\n");
    console.log("Sello actualizado");
  } else revisar();
}

module.exports = { huella, archivos, revisar };
