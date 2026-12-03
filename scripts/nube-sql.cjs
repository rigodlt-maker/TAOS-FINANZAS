// Nube F5 · Junta el SQL de instalación de las 4 apps en uno solo para el servidor de TAOS Nube (un proyecto de Supabase
// para todas). Se corre desde taos-finanzas con las otras 3 plantillas a un lado (../taos-fit, ../taos-cerebro, ../taos-panel),
// todas en la rama nube-1. Se corre una sola vez en el proyecto nuevo (la primera migración de Finanzas no se repite).
const fs = require("fs");
const partes = [
  ["Administrador Tao (Finanzas)", "supabase/instalar.sql"],
  ["Tao Fit", "../taos-fit/supabase/instalar.sql"],
  ["Segundo Cerebro", "../taos-cerebro/supabase/instalar.sql"],
  ["Optimizador de Vida", "../taos-panel/supabase/instalar.sql"],
  // Planes Gratis y Pro (solo Nube): va al final porque usa las tablas de las apps y la de suscripciones
  ["Planes Gratis y Pro (solo TAOS Nube)", "supabase/nube/planes.sql"],
  ["Planes Gratis y Pro de Segundo Cerebro (solo TAOS Nube)", "../taos-cerebro/supabase/nube/planes.sql"],
  ["Piloto cerrado: medición mínima (solo TAOS Nube)", "supabase/nube/piloto.sql"],
];
const cabeza = `-- TAOS Nube · instalación completa del servidor (las 4 apps en un solo proyecto de Supabase).
-- Córrelo UNA sola vez, en el proyecto nuevo de Supabase (SQL Editor › Run). Las actualizaciones después se piden aparte.
-- Generado con: node scripts/nube-sql.cjs (no editar a mano)
`;
const cuerpo = partes.map(([nombre, ruta]) => `\n-- ################ ${nombre} ################\n${fs.readFileSync(ruta, "utf8").trim()}\n`).join("");
fs.writeFileSync("supabase/nube/instalar-nube.sql", cabeza + cuerpo);
console.log("supabase/nube/instalar-nube.sql:", (cabeza + cuerpo).split("\n").length, "líneas");

// Para el servidor de Nube YA instalado: solo lo nuevo del freemium y del piloto, en un archivo para pegar una vez
// (se puede repetir sin problema). Mismo orden: planes de Administrador, planes de Cerebro y medición del piloto.
const nuevos = partes.slice(-3);
const cabezaPiloto = `-- TAOS Nube · Actualización para el piloto cerrado: planes Gratis/Pro (Administrador y Segundo Cerebro) y medición.
-- Pégalo en Supabase › SQL Editor del proyecto TAOS Nube y toca Run. Se puede correr más de una vez. No borra datos.
-- Generado con: node scripts/nube-sql.cjs (no editar a mano)
`;
const cuerpoPiloto = nuevos.map(([nombre, ruta]) => `\n-- ################ ${nombre} ################\n${fs.readFileSync(ruta, "utf8").trim()}\n`).join("");
fs.writeFileSync("supabase/nube/actualizar-piloto.sql", cabezaPiloto + cuerpoPiloto);
console.log("supabase/nube/actualizar-piloto.sql:", (cabezaPiloto + cuerpoPiloto).split("\n").length, "líneas");
