const fs = require('fs');
const path = require('path');
const { getPool } = require('./db');
const { FUENTES, DIMENSION, ZONAL, FARMACIA_INFO } = require('./fuentes');

// Fechas del DW, nombres de farmacias y zonales (01/12/2026).
// Copiado del Tablero Gerencial (cod/api/src/ventas.js), que ya esta validado contra el DW:
// leerFechas, leerSucursales y zonales son las mismas consultas.
//
// Copia en disco (02/12/2026). Antes vivian solo en memoria: al reiniciar el contenedor, el primer
// /api/filtros tenia que ir al DW, y si coincidia con una recarga (0, 6, 12 y 18 h) el tablero quedaba
// esperando (visto en pre: el DW corto la consulta por un bloqueo con la carga). Ahora se guardan en
// DIM_ARCHIVO y al arrancar se cargan de ahi. Si lo guardado esta vencido se responde con eso igual
// y se refresca en segundo plano: nunca se espera al DW si hay algo guardado.

const DIM_ARCHIVO = process.env.DIM_ARCHIVO || path.join(__dirname, '..', 'datos', 'dimensiones.json');
let guardarT = null;
function guardarDisco() {
  clearTimeout(guardarT);
  guardarT = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(DIM_ARCHIVO), { recursive: true });
      const dato = x => x.v && { t: x.t, v: x.v instanceof Map ? [...x.v.entries()] : x.v };
      fs.writeFileSync(DIM_ARCHIVO + '.tmp', JSON.stringify({ formato: 1, fechas: dato(ultimas), sucursales: dato(dim), zonales: dato(zon), info: dato(inf) }));
      fs.renameSync(DIM_ARCHIVO + '.tmp', DIM_ARCHIVO);
    } catch (e) { console.error('Dimensiones: no se pudieron guardar en disco:', e.message); }
  }, 2000);
}
function cargarDeDisco() {
  try {
    const d = JSON.parse(fs.readFileSync(DIM_ARCHIVO, 'utf8'));
    if (d.formato !== 1) return;
    if (d.fechas) ultimas = d.fechas;
    if (d.sucursales) dim = { t: d.sucursales.t, v: new Map(d.sucursales.v) };
    if (d.zonales) zon = { t: d.zonales.t, v: new Map(d.zonales.v) };
    if (d.info) inf = { t: d.info.t, v: new Map(d.info.v) };
    console.log(`Dimensiones: copia en disco cargada (ultimo dia cerrado ${ultimas.v ? ultimas.v.cerrado : '?'}, ${dim.v ? dim.v.size : 0} farmacias)`);
  } catch (e) {
    console.log(e.code === 'ENOENT' ? 'Dimensiones: sin copia en disco todavia' : 'Dimensiones: no se pudo leer la copia en disco: ' + e.message);
  }
}
// Devuelve lo guardado si hay (y si vencio lo refresca en segundo plano, una sola vez a la vez);
// si no hay nada, espera al DW. forzar = esperar al DW (lo usa el precalentado); si falla, lo guardado.
function conCopia(caja, ttl, leer, nombre, forzar) {
  if (caja.v && !forzar) {
    if (Date.now() - caja.t >= ttl && !caja.enCurso) {
      caja.enCurso = leer().catch(e => console.error(`${nombre}: no se pudo refrescar (sigue lo guardado):`, e.message))
        .finally(() => { caja.enCurso = null; });
    }
    return Promise.resolve(caja.v);
  }
  // Sin nada guardado: una sola consulta a la vez (si el DW esta colgado, no se apilan pedidos).
  if (!caja.v && caja.enCurso) return caja.enCurso;
  const p = leer().catch(e => { if (caja.v) return caja.v; throw e; });
  if (!caja.v) { caja.enCurso = p; p.catch(() => {}).finally(() => { caja.enCurso = null; }); }
  return p;
}

// ── Fechas: texto AAAA-MM-DD en JS ─────────────────────────────────────────
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const aDate = s => new Date(s + 'T00:00:00Z');
const aTexto = d => d.toISOString().slice(0, 10);
const sumarDias = (s, n) => { const d = aDate(s); d.setUTCDate(d.getUTCDate() + n); return aTexto(d); };
// Devuelve siempre el dia 1 del mes resultante.
const sumarMeses = (s, n) => { const d = aDate(s); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); return aTexto(d); };
const finDeMes = s => sumarDias(sumarMeses(s, 1), -1);
// Mismo dia n meses antes; si ese mes es mas corto, su ultimo dia (31/3 -> 28/2), como DATEADD.
const menosMeses = (s, n) => {
  const [y, m, d] = s.split('-').map(Number);
  const ini = sumarMeses(`${y}-${String(m).padStart(2, '0')}-01`, -n);
  const ultimo = Number(finDeMes(ini).slice(8));
  return ini.slice(0, 8) + String(Math.min(d, ultimo)).padStart(2, '0');
};
const menosUnAnio = s => menosMeses(s, 12);
const diasEntre = (a, b) => Math.round((aDate(b) - aDate(a)) / 864e5);

// ── Ultimo dia con datos y ultimo dia CERRADO (de ayer para atras) ──────────
// El dia en curso se esta cargando: no se muestra. Si la consulta falla (carga del DW en
// curso), se usa la ultima fecha conocida.
const TTL = 30 * 60 * 1000;
let ultimas = { t: 0, v: null };
function fechas(forzar = false) { return conCopia(ultimas, TTL, leerFechas, 'Fechas', forzar); }
async function leerFechas() {
  const pool = await getPool();
  const partes = FUENTES.map(f => `SELECT CONVERT(varchar(10), MAX(${f.columnas.fecha}), 23) AS f,
      CONVERT(varchar(10), MAX(CASE WHEN ${f.columnas.fecha} < CAST(GETDATE() AS date) THEN ${f.columnas.fecha} END), 23) AS c
      FROM ${f.nombre}`).join(' UNION ALL ');
  const filas = (await pool.request().query(partes)).recordset;
  const mayor = xs => xs.filter(Boolean).sort().pop() || null;
  const max = mayor(filas.map(x => x.f)), cerrado = mayor(filas.map(x => x.c)) || max;
  ultimas = { t: Date.now(), v: { max, cerrado } };
  guardarDisco();
  return ultimas.v;
}

// ── Nombre y tipo de cada farmacia (se guarda 6 h) ──────────────────────────
// Tipo = el del ultimo dia con un tipo real; nombre = el del ultimo dia (ver el Gerencial:
// con MAX() sobre toda la historia las farmacias nuevas quedaban "Sin Tipo"). Las que no estan
// en la venta diaria se completan con comercial.VW_Dim_Farmacia. Si una no esta en ninguna,
// se muestra su numero, para que se note.
const SIN_TIPO = 'Sin Tipo';
const SEIS_H = 6 * 60 * 60 * 1000;
let dim = { t: 0, v: null };
function sucursales() { return conCopia(dim, SEIS_H, leerSucursales, 'Farmacias'); }
async function leerSucursales() {
  const c = DIMENSION.columnas;
  const pool = await getPool();
  const r = await pool.request().query(`
    WITH d AS (
      SELECT CAST(${c.sucursal} AS nvarchar(100)) AS id, ${c.farmacia} AS nombre, ${c.tipo} AS tipo, ${c.fecha} AS fecha
      FROM ${DIMENSION.nombre}
    ), t AS (
      SELECT id, tipo, ROW_NUMBER() OVER (PARTITION BY id ORDER BY
        CASE WHEN ISNULL(LTRIM(RTRIM(tipo)), '') IN ('', '${SIN_TIPO}') THEN 1 ELSE 0 END, fecha DESC) AS n
      FROM d
    ), m AS (
      SELECT id, nombre, ROW_NUMBER() OVER (PARTITION BY id ORDER BY
        CASE WHEN ISNULL(LTRIM(RTRIM(nombre)), '') = '' THEN 1 ELSE 0 END, fecha DESC) AS n
      FROM d
    )
    SELECT t.id, m.nombre, t.tipo FROM t LEFT JOIN m ON m.id = t.id AND m.n = 1 WHERE t.n = 1`);
  const v = new Map(r.recordset.map(f => [f.id, { nombre: f.nombre, tipo: f.tipo }]));
  try {
    const z = ZONAL.columnas;
    const r2 = await pool.request().query(`
      SELECT CAST(${z.sucursal} AS nvarchar(100)) AS id, Farmacia AS nombre, Tipo AS tipo FROM ${ZONAL.nombre}`);
    for (const f of r2.recordset) {
      const x = v.get(f.id);
      if (!x) v.set(f.id, { nombre: f.nombre, tipo: f.tipo });
      else if (!String(x.nombre || '').trim()) x.nombre = f.nombre;
    }
  } catch (e) { console.error('Farmacias de comercial.VW_Dim_Farmacia:', e.message); }
  dim = { t: Date.now(), v };
  guardarDisco();
  return dim.v;
}
const tipoDe = d => (d && d.tipo ? String(d.tipo).trim() : '') || SIN_TIPO;

// ── Zonal (= Responsable) de cada farmacia (se guarda 6 h) ──────────────────
// Map id -> nombre de la zonal. Las que no estan en la vista van como "Sin zonal".
const SIN_ZONAL = 'Sin zonal';
let zon = { t: 0, v: null };
async function leerZonales() {
  const c = ZONAL.columnas;
  const pool = await getPool();
  const r = await pool.request().query(`
    SELECT CAST(${c.sucursal} AS nvarchar(100)) AS id, MAX(CAST(${c.zonal} AS nvarchar(20))) AS zid, MAX(${c.responsable}) AS nombre
    FROM ${ZONAL.nombre} GROUP BY CAST(${c.sucursal} AS nvarchar(100))`);
  zon = { t: Date.now(), v: new Map(r.recordset.map(f => [f.id, String(f.nombre || '').trim() || (f.zid == null ? SIN_ZONAL : 'Zonal ' + f.zid)])) };
  guardarDisco();
  return zon.v;
}
function zonales() { return conCopia(zon, SEIS_H, leerZonales, 'Zonales'); }
const zonalDe = (z, id) => z.get(String(id)) || SIN_ZONAL;

// ── Maestro de farmacias para Info farmacias (03/12; se guarda 6 h) ──────────
// Map id -> { nombre, tipo, origen, piloto, cluster } de FARMACIA_INFO. Textos recortados; vacio = null.
let inf = { t: 0, v: null };
async function leerInfoFarmacias() {
  const c = FARMACIA_INFO.columnas;
  const pool = await getPool();
  const r = await pool.request().query(`
    SELECT CAST(${c.sucursal} AS nvarchar(100)) AS id, ${c.nombre} AS nombre, ${c.tipo} AS tipo,
      ${c.origen} AS origen, ${c.piloto} AS piloto, ${c.cluster} AS cluster
    FROM ${FARMACIA_INFO.nombre}`);
  const t = x => (x == null ? null : String(x).trim() || null);
  inf = { t: Date.now(), v: new Map(r.recordset.map(f => [f.id, { nombre: t(f.nombre), tipo: t(f.tipo), origen: t(f.origen), piloto: t(f.piloto), cluster: t(f.cluster) }])) };
  guardarDisco();
  return inf.v;
}
function infoFarmacias() { return conCopia(inf, SEIS_H, leerInfoFarmacias, 'Info farmacias'); }

module.exports = {
  cargarDeDisco, fechas, sucursales, zonales, zonalDe, tipoDe, infoFarmacias, SIN_ZONAL,
  util: { FECHA, aDate, aTexto, sumarDias, sumarMeses, finDeMes, menosMeses, menosUnAnio, diasEntre }
};
