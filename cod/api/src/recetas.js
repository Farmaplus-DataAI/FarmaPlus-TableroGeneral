const fs = require('fs');
const path = require('path');
const { getPool, sql } = require('./db');
const { RECETAS, fuera } = require('./fuentes');
const { util: U } = require('./ventas');

// Recetas por dia x farmacia, en memoria (02/12/2026). Para Mes a mes: SOLO TOTALES (el detalle de
// recetas va en el Tablero de Compras).
// Fuente: DW.TH_Recetas (una fila por linea de receta; solo Plex, desde 2025-01-01).
// OJO: la tabla tiene datos personales de pacientes; aca solo se cuenta, nunca se leen esas columnas.
// Regla (01/12): recetas distintas por farmacia + IDReceta, por fecha de dispensacion, sin notas de
// credito (Tipo NC). FV (factura), TF (ticket fiscal) y RM (recibo manual) cuentan. Tipo viene con
// espacios al final ('NC '): se compara recortado.
// Una receta se cuenta en el dia en que se dispenso; sumar dias da el total del periodo.
// Carga y refresco como memoria.js: al arrancar desde disco; si no hay, mes por mes; despues los dias
// que falten y, cada hora, los ultimos 7 dias.

const DESDE = '2025-01-01'; // la tabla empieza ahi
const DIAS_REFRESCO = 7;
const REFRESCO_MS = 60 * 60 * 1000;
const FORMATO = 2; // 2 (03/12): sin las farmacias administrativas (EXCLUIDAS de fuentes.js)
const ARCHIVO = process.env.RECETAS_ARCHIVO || path.join(__dirname, '..', 'datos', 'recetas.json');
const c = RECETAS.columnas;

const estado = { lista: false, desde: null, hasta: null, actualizada: null, cargando: false, error: null };
let dias = new Map(); // 'AAAA-MM-DD' -> { sucursal: recetas }

async function leerRango(d0, d1) {
  const pool = await getPool();
  const r = await pool.request()
    .input('d0', sql.VarChar(8), d0.replace(/-/g, ''))
    .input('d1', sql.VarChar(8), U.sumarDias(d1, 1).replace(/-/g, ''))
    .query(`
      SELECT CONVERT(varchar(10), ${c.fecha}, 23) AS fecha, CAST(${c.sucursal} AS nvarchar(100)) AS sucursal,
             COUNT(DISTINCT ${c.receta}) AS n
      FROM ${RECETAS.nombre}
      WHERE ${c.fecha} >= @d0 AND ${c.fecha} < @d1 AND LTRIM(RTRIM(ISNULL(${c.tipo}, ''))) <> 'NC'${fuera(c.sucursal)}
      GROUP BY ${c.fecha}, ${c.sucursal}
      OPTION (RECOMPILE)
    `);
  const nuevos = new Map();
  for (let d = d0; d <= d1; d = U.sumarDias(d, 1)) nuevos.set(d, {});
  for (const f of r.recordset) (nuevos.get(f.fecha) || nuevos.set(f.fecha, {}).get(f.fecha))[f.sucursal] = Number(f.n) || 0;
  return nuevos;
}

function guardar() {
  try {
    fs.mkdirSync(path.dirname(ARCHIVO), { recursive: true });
    fs.writeFileSync(ARCHIVO + '.tmp', JSON.stringify({ formato: FORMATO, ...estado, cargando: false, dias: [...dias.entries()] }));
    fs.renameSync(ARCHIVO + '.tmp', ARCHIVO);
  } catch (e) { console.error('Recetas: no se pudo guardar en disco:', e.message); }
}
function cargarDeDisco() {
  try {
    const d = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));
    if (d.formato !== FORMATO) return console.log('Recetas: copia en disco de otro formato, se descarta');
    dias = new Map(d.dias);
    Object.assign(estado, { desde: d.desde, hasta: d.hasta, actualizada: d.actualizada, lista: true });
    console.log(`Recetas: copia en disco cargada (${estado.desde} a ${estado.hasta})`);
  } catch (e) {
    console.log(e.code === 'ENOENT' ? 'Recetas: sin copia en disco, se arma desde el DW' : 'Recetas: no se pudo leer la copia en disco: ' + e.message);
  }
}
function aplicar(nuevos, hasta) {
  for (const [d, f] of nuevos) dias.set(d, f);
  const fin = !estado.hasta || hasta > estado.hasta ? hasta : estado.hasta;
  Object.assign(estado, { desde: DESDE, hasta: fin, actualizada: new Date().toISOString(), lista: true });
  guardar();
}

// Lo llama el precalentado (index.js), despues de la memoria de venta.
async function mantener(cerrado) {
  if (estado.cargando || !cerrado) return;
  estado.cargando = true; estado.error = null;
  const t0 = Date.now();
  try {
    if (!estado.lista) {
      for (let m = DESDE; m <= cerrado; m = U.sumarMeses(m, 1)) {
        const fin = U.finDeMes(m) < cerrado ? U.finDeMes(m) : cerrado, t = Date.now();
        aplicar(await leerRango(m, fin), fin);
        console.log(`Recetas: ${m.slice(0, 7)} cargado en ${((Date.now() - t) / 1000).toFixed(1)} s`);
      }
      console.log(`Recetas listas: ${DESDE} a ${cerrado} en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      return;
    }
    const vencida = Date.now() - new Date(estado.actualizada).getTime() > REFRESCO_MS;
    if (cerrado <= estado.hasta && !vencida) return;
    const hueco = U.sumarDias(estado.hasta, 1);
    const d0 = vencida ? [U.sumarDias(cerrado, -(DIAS_REFRESCO - 1)), hueco].sort()[0] : hueco;
    aplicar(await leerRango(d0, cerrado), cerrado);
    console.log(`Recetas actualizadas: ${d0} a ${cerrado} en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  } catch (e) {
    estado.error = e.message;
    console.error('Recetas: no se pudo cargar / actualizar (queda lo que habia):', e.message);
  } finally {
    estado.cargando = false;
  }
}

// Recetas de d0..d1 (inclusive) de las farmacias elegidas (null = todas). null si no cubre el rango.
function total(d0, d1, sucursales) {
  if (!estado.lista || d0 < estado.desde || d1 > estado.hasta) return null;
  const sel = sucursales && new Set(sucursales.map(String));
  let n = 0;
  for (let d = d0; d <= d1; d = U.sumarDias(d, 1)) {
    for (const [s, x] of Object.entries(dias.get(d) || {})) if (!sel || sel.has(s)) n += x;
  }
  return n;
}
// Farmacias que aparecen en recetas (para controlar que el codigo sea el mismo que en la venta).
function sucursalesConRecetas() {
  const s = new Set();
  for (const f of dias.values()) for (const k of Object.keys(f)) s.add(k);
  return [...s];
}
const resumen = () => ({ ...estado });

module.exports = { cargarDeDisco, mantener, total, sucursalesConRecetas, resumen };
