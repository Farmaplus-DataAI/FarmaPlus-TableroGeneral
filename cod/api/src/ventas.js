const { getPool } = require('./db');
const { FUENTES, DIMENSION, ZONAL } = require('./fuentes');

// Fechas del DW, nombres de farmacias y zonales (01/12/2026).
// Copiado del Tablero Gerencial (cod/api/src/ventas.js), que ya esta validado contra el DW:
// leerFechas, leerSucursales y zonales son las mismas consultas.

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
async function fechas(forzar = false) {
  if (ultimas.v && !forzar && Date.now() - ultimas.t < TTL) return ultimas.v;
  try { return await leerFechas(); } catch (e) { if (ultimas.v) return ultimas.v; throw e; }
}
async function leerFechas() {
  const pool = await getPool();
  const partes = FUENTES.map(f => `SELECT CONVERT(varchar(10), MAX(${f.columnas.fecha}), 23) AS f,
      CONVERT(varchar(10), MAX(CASE WHEN ${f.columnas.fecha} < CAST(GETDATE() AS date) THEN ${f.columnas.fecha} END), 23) AS c
      FROM ${f.nombre}`).join(' UNION ALL ');
  const filas = (await pool.request().query(partes)).recordset;
  const mayor = xs => xs.filter(Boolean).sort().pop() || null;
  const max = mayor(filas.map(x => x.f)), cerrado = mayor(filas.map(x => x.c)) || max;
  ultimas = { t: Date.now(), v: { max, cerrado } };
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
async function sucursales() {
  if (dim.v && Date.now() - dim.t < SEIS_H) return dim.v;
  try { return await leerSucursales(); } catch (e) { if (dim.v) return dim.v; throw e; }
}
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
  return dim.v;
}
const tipoDe = d => (d && d.tipo ? String(d.tipo).trim() : '') || SIN_TIPO;

// ── Zonal (= Responsable) de cada farmacia (se guarda 6 h) ──────────────────
// Map id -> nombre de la zonal. Las que no estan en la vista van como "Sin zonal".
const SIN_ZONAL = 'Sin zonal';
let zon = { t: 0, v: null };
async function zonales() {
  if (zon.v && Date.now() - zon.t < SEIS_H) return zon.v;
  try {
    const c = ZONAL.columnas;
    const pool = await getPool();
    const r = await pool.request().query(`
      SELECT CAST(${c.sucursal} AS nvarchar(100)) AS id, MAX(CAST(${c.zonal} AS nvarchar(20))) AS zid, MAX(${c.responsable}) AS nombre
      FROM ${ZONAL.nombre} GROUP BY CAST(${c.sucursal} AS nvarchar(100))`);
    zon = { t: Date.now(), v: new Map(r.recordset.map(f => [f.id, String(f.nombre || '').trim() || (f.zid == null ? SIN_ZONAL : 'Zonal ' + f.zid)])) };
    return zon.v;
  } catch (e) { if (zon.v) return zon.v; throw e; }
}
const zonalDe = (z, id) => z.get(String(id)) || SIN_ZONAL;

module.exports = {
  fechas, sucursales, zonales, zonalDe, tipoDe, SIN_ZONAL,
  util: { FECHA, aDate, aTexto, sumarDias, sumarMeses, finDeMes, menosMeses, menosUnAnio, diasEntre }
};
