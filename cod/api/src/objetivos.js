const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { getPoolLargo } = require('./db');
const { CLASE_AGRUPADA, EXCLUIDAS } = require('./fuentes');

// Objetivos (10/12/2026), para Cumplimiento. Dos cosas:
//
// 1) El archivo de metas: datos/objetivos.json.gz (OBJETIVOS_ARCHIVO), que arma
//    dev/convertir-objetivos.py desde el Excel del presupuesto (hoja Base) y se copia al volumen de
//    datos. Por dia x farmacia x clase del Excel (o solo el total de la farmacia: clase -1), con
//    Meta 1 (Ppto), Meta 2 y Meta 3 (Acel 1) en unidades y pesos. Tiene datos reales: nunca al repo.
//    Se relee solo si cambia la fecha del archivo.
//
// 2) La equivalencia clase del maestro -> clase agrupada de gold (CLASE_AGRUPADA de fuentes.js):
//    una consulta lenta (~75 s), por eso de fondo, una vez por dia y con copia en disco
//    (datos/clases-agrupadas.json).
//
// Grupos de Cumplimiento: las clases agrupadas de gold, con dos reglas acordadas con Ignacio (10/12):
//   - J01033 SUPLEMENTOS va junto con J0104 (la meta J0104 «Nutricion: Suplementos y Leches» se
//     compara contra las dos). Toda la clase FARMACIA › SUPLEMENTOS cae ahi (gold manda 48
//     productos a Resto Farma; como la memoria guarda la clase por nombre, van con el resto).
//   - Hasta octubre de 2026 la meta de ETICOS incluye OTX: la venta de OTX (J0112) antes de
//     OTX_DESDE se suma a ETICOS (J0101).
// Los IDs viejos del Excel (enero-abril 2026: J0105, J02...J07) y las filas por unidad sin clase
// (febrero 2026) se pasan a la agrupada que corresponde (EXCEL_CLASE y EXCEL_UNIDAD).

const ARCHIVO = process.env.OBJETIVOS_ARCHIVO || path.join(__dirname, '..', 'datos', 'objetivos.json.gz');
const ARCHIVO_EQ = process.env.AGRUPADAS_ARCHIVO || path.join(__dirname, '..', 'datos', 'clases-agrupadas.json');
const DIA_MS = 24 * 60 * 60 * 1000;
const OTX_DESDE = '2026-11-01';

// Orden de la tabla: unidad de negocio y clase agrupada (las 12 de gold, J01033 dentro de J0104).
const GRUPOS = [
  { id: 'J0101', linea: 'FARMACIA', nombre: 'ETICOS MED' },
  { id: 'J0102', linea: 'FARMACIA', nombre: 'OTC MED' },
  { id: 'J0104', linea: 'FARMACIA', nombre: 'SUPLEMENTOS Y LECHES' },
  { id: 'J0111', linea: 'FARMACIA', nombre: 'NUTRICION' },
  { id: 'J0112', linea: 'FARMACIA', nombre: 'OTX MED' },
  { id: 'J111', linea: 'FARMACIA', nombre: 'RESTO FARMA' },
  { id: 'J2111', linea: 'PERFUMERIA', nombre: 'PERFUMERIA' },
  { id: 'J311', linea: 'DERMOCOSMETICA', nombre: 'DERMOCOSMETICA' },
  { id: 'J411', linea: 'HOGAR', nombre: 'HOGAR' },
  { id: 'J511', linea: 'ALIMENTOS Y BEBIDAS', nombre: 'ALIMENTOS Y BEBIDAS', kiosco: true },
  { id: 'J611', linea: 'VARIOS', nombre: 'VARIOS' }
];
const G = new Map(GRUPOS.map((g, i) => [g.id, i]));
const VARIOS = G.get('J611');
// Clase agrupada de gold -> grupo (las que no estan, a Varios con un aviso en el log).
const DW_GRUPO = { J01033: 'J0104' };
// Clase del Excel -> grupo. Unidad del Excel sin clase -> grupo (J01 sin clase: solo el total).
const EXCEL_CLASE = { J0105: 'J111', J02: 'J2111', J03: 'J311', J04: 'J411', J05: 'J511', J06: 'J611', J07: 'J611' };
const EXCEL_UNIDAD = { J02: 'J2111', J03: 'J311', J04: 'J411', J05: 'J511', J06: 'J611', J07: 'J611', J15: 'J611' };

// ── 1) Archivo de metas ────────────────────────────────────────────────────
let obj = null; // { mtime, archivo, generado, desde, hasta, fecha[], farm[], grupo Int8Array, m Float64Array(n*6) }
function archivo() {
  let st;
  try { st = fs.statSync(ARCHIVO); } catch { return null; }
  if (obj && obj.mtime === st.mtimeMs) return obj;
  try {
    const o = JSON.parse(zlib.gunzipSync(fs.readFileSync(ARCHIVO)));
    if (o.formato !== 1) throw new Error(`formato ${o.formato}, se espera 1`);
    const grupoDe = o.clases.map(([idUn, , idCl]) => {
      const id = idCl ? (EXCEL_CLASE[idCl] || idCl) : EXCEL_UNIDAD[idUn];
      return G.has(id) ? G.get(id) : -1;
    });
    const sinGrupo = o.clases.filter((c, i) => grupoDe[i] < 0 && c[2]);
    if (sinGrupo.length) console.error('Objetivos: clases del Excel sin grupo (van al total de la farmacia):', sinGrupo.map(c => c[2]).join(', '));
    const fuera = new Set(EXCLUIDAS);
    const filas = o.filas.filter(f => !fuera.has(String(f[1])));
    const n = filas.length;
    const x = { mtime: st.mtimeMs, archivo: o.archivo, generado: o.generado, desde: o.desde, hasta: o.hasta,
      fecha: new Array(n), farm: new Array(n), grupo: new Int8Array(n), m: new Float64Array(n * 6) };
    filas.forEach((f, i) => {
      x.fecha[i] = f[0]; x.farm[i] = String(f[1]); x.grupo[i] = f[2] < 0 ? -1 : grupoDe[f[2]];
      for (let k = 0; k < 6; k++) x.m[i * 6 + k] = f[3 + k] == null ? NaN : f[3 + k];
    });
    obj = x;
    console.log(`Objetivos: ${o.archivo} (generado ${o.generado}), ${n} filas, ${o.desde} a ${o.hasta}`);
    return obj;
  } catch (e) {
    console.error('Objetivos: no se pudo leer el archivo:', e.message);
    return obj; // si habia uno anterior, queda ese
  }
}

// Metas del rango [d0, d1] por farmacia: Map farm -> { g: [NG] de Float64Array(6) | null, total:
// Float64Array(6) | null } (total = filas sin clase). NaN = esa meta no vino en ninguna fila.
function metas(d0, d1) {
  const o = archivo();
  if (!o) return null;
  const por = new Map();
  const suma = (dest, i) => { for (let k = 0; k < 6; k++) { const v = o.m[i * 6 + k]; if (!Number.isNaN(v)) dest[k] = (Number.isNaN(dest[k]) ? 0 : dest[k]) + v; } };
  for (let i = 0; i < o.fecha.length; i++) {
    const f = o.fecha[i];
    if (f < d0 || f > d1) continue;
    let x = por.get(o.farm[i]);
    if (!x) por.set(o.farm[i], x = { g: new Array(GRUPOS.length).fill(null), total: null });
    const g = o.grupo[i];
    if (g < 0) suma(x.total || (x.total = new Float64Array(6).fill(NaN)), i);
    else suma(x.g[g] || (x.g[g] = new Float64Array(6).fill(NaN)), i);
  }
  return por;
}

// ── 2) Equivalencia clase del maestro -> grupo ─────────────────────────────
const eq = { leido: null, filas: null, cargando: false, error: null };
const limpio = t => String(t == null ? '' : t).trim().replace(/\s+/g, ' ');
function cargarDeDisco() {
  try {
    const x = JSON.parse(fs.readFileSync(ARCHIVO_EQ, 'utf8'));
    if (x.formato === 1 && Array.isArray(x.filas)) { eq.leido = x.leido; eq.filas = x.filas; indice = null; }
  } catch { /* no hay copia: se lee del DW */ }
  archivo();
}
async function mantener() {
  if (eq.cargando || (eq.leido && Date.now() - new Date(eq.leido).getTime() < DIA_MS)) return;
  eq.cargando = true;
  const t0 = Date.now();
  try {
    const c = CLASE_AGRUPADA.columnas;
    const r = (await (await getPoolLargo()).request().query(`
      SELECT ${c.udn} AS udn, ${c.clase} AS clase, ${c.id} AS id, COUNT(*) AS n
      FROM ${CLASE_AGRUPADA.nombre} GROUP BY ${c.udn}, ${c.clase}, ${c.id}`)).recordset;
    eq.filas = r.map(f => [limpio(f.udn), limpio(f.clase), limpio(f.id), f.n]);
    eq.leido = new Date().toISOString(); eq.error = null; indice = null;
    fs.mkdirSync(path.dirname(ARCHIVO_EQ), { recursive: true });
    fs.writeFileSync(ARCHIVO_EQ, JSON.stringify({ formato: 1, leido: eq.leido, filas: eq.filas }));
    console.log(`Clases agrupadas: ${eq.filas.length} pares unidad|clase en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  } catch (e) {
    eq.error = e.message;
    console.error('Clases agrupadas: no se pudieron leer (queda lo que habia):', e.message);
  } finally { eq.cargando = false; }
}

// 'UNIDAD|CLASE' (como la memoria de unidad de negocio) -> indice de grupo. Si la clase cae en
// varias agrupadas: J01033 primero (regla de Suplementos), si no la de mas productos.
let indice = null;
function grupoDe(par) {
  if (!eq.filas) return null;
  if (!indice) {
    const por = new Map(), avisados = new Set();
    for (const [udn, clase, id, n] of eq.filas) {
      const k = `${udn}|${clase}`;
      const a = por.get(k);
      if (!a || (id === 'J01033') || (a.id !== 'J01033' && n > a.n)) por.set(k, { id, n });
    }
    indice = new Map();
    for (const [k, { id }] of por) {
      const g = DW_GRUPO[id] || id;
      if (!G.has(g) && !avisados.has(id)) { avisados.add(id); console.error(`Clases agrupadas: ${id} no esta en los grupos de Cumplimiento (va a Varios)`); }
      indice.set(k, G.has(g) ? G.get(g) : VARIOS);
    }
  }
  return indice.has(par) ? indice.get(par) : VARIOS; // fuera del maestro (NO CATEGORIZADO): Varios, como gold
}

const resumen = () => ({ archivo: obj && { archivo: obj.archivo, generado: obj.generado, desde: obj.desde, hasta: obj.hasta },
  agrupadas: { leido: eq.leido, pares: eq.filas ? eq.filas.length : 0, cargando: eq.cargando, error: eq.error } });
const equivalenciaLista = () => !!eq.filas;

module.exports = { GRUPOS, OTX_DESDE, G, archivo, metas, grupoDe, mantener, cargarDeDisco, equivalenciaLista, resumen };
