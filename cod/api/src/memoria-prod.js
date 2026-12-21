const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');
const { getPool, sql } = require('./db');
const { MAESTRO, MAESTRO_EXTRA, base } = require('./fuentes');
const { util: U } = require('./ventas');
const cargas = require('./cargas');

// Memoria de productos (10/12/2026), para Buscador, Productos y Laboratorio.
//   - Renglon = dia x farmacia x origen x canal x producto, con unidades y venta. Por DIA porque los
//     analistas necesitan ver cuanto vende cada producto por dia (Ignacio, 10/12).
//   - El DW solo suma por producto: NO cruza el maestro (asi un mes tarda ~3 s y no ~30 s). El
//     maestro (descripcion, laboratorio, marca, unidad de negocio, clase) se lee aparte, una vez por
//     dia (~0,5 s), y se cruza en el tablero.
//   - Ventana: 24 meses antes del mes del ultimo dia cerrado, como la de unidad de negocio.
//   - Medido con diag/volumen-productos.js (noviembre 2026): ~1,6 M renglones por mes, ~38 M en 24
//     meses, ~720 MB en RAM. El servidor tiene 31 GB (26 libres). El disco esta al 89 %: la copia en
//     disco va COMPRIMIDA, un archivo por mes (MEMORIA_PROD_DIR/AAAA-MM.bin.gz) + el diccionario y el
//     maestro (dic.json.gz). Cada vez se reescriben solo los meses que cambiaron.
//   - APARTE de las otras memorias: si falla o se esta armando, el resto del tablero sigue igual.
// Carga y actualizacion como memoria-udn.js (la llama el precalentado despues de esa, sin esperarla):
// al arrancar, del disco; si no hay, mes por mes desde el DW; despues de cada carga del DW (21/12, antes cada hora), los meses de los ultimos 7
// dias; de noche, los ultimos 6 meses (13 una vez por mes). Se relee y recien al final se reemplaza: si el DW falla a
// mitad, queda lo que habia. MEMORIA_PROD=no la apaga.

const PRENDIDA = (process.env.MEMORIA_PROD || 'si') !== 'no';
const MESES_VENTANA = 24;
const DIAS_REFRESCO = 7;
const MAESTRO_MS = 24 * 60 * 60 * 1000;
const HORA = Number(process.env.MEMORIA_HORA || 4);
// De noche (21/12, como el Gerencial): los ultimos MEMORIA_MESES meses (6); la primera noche de cada
// mes (o la primera despues de un arranque sin ese dato), MESES_MES (13), para tomar correcciones
// viejas del DW (migracion de Lider a Plex). Cada carga del DW ya relee sus ultimos dias.
const MESES_NOCHE = Number(process.env.MEMORIA_MESES) || 6, MESES_MES = 13;
const FORMATO = 1; // 1 (10/12): primera version (sin las farmacias administrativas, EXCLUIDAS de fuentes.js)
const DIR = process.env.MEMORIA_PROD_DIR || path.join(__dirname, '..', 'datos', 'prod');
const SIN_LAB = 'SIN LABORATORIO', SIN_DESC = '(sin descripción)', SIN_UDN = 'NO CATEGORIZADO', SIN_CLASE = '(sin clase)';
const gzip = promisify(zlib.gzip);

// Columnas de cada bloque (un mes): dia del mes, codigos (ver dic) y medidas. ~21 bytes por renglon.
const COLS = [['dia', Uint8Array], ['suc', Uint16Array], ['orig', Uint8Array], ['canal', Uint8Array], ['prod', Uint32Array],
  ['u', Float32Array], ['v', Float64Array]];

const estado = { lista: false, desde: null, hasta: null, actualizada: null, cargando: false, progreso: null, error: null, noche: null, maestroLeido: null };
let meses = new Map();                                    // 'AAAA-MM' -> { n, dia, suc, ... }
const dic = { suc: [], orig: [], canal: [], prod: [] };   // indice -> texto (los codigos solo crecen)
const idx = { suc: new Map(), orig: new Map(), canal: new Map(), prod: new Map() };
const codigo = (k, v) => {
  const t = v == null ? '' : String(v);
  let i = idx[k].get(t);
  if (i === undefined) { i = dic[k].length; idx[k].set(t, i); dic[k].push(t); }
  return i;
};
// Maestro: id de producto (texto) -> { d: descripcion, l: laboratorio, m: marca, n: unidad de negocio, c: clase }
let maestro = new Map();
const limpio = t => String(t == null ? '' : t).trim().replace(/\s+/g, ' ');

const ventana = cerrado => U.sumarMeses(cerrado.slice(0, 8) + '01', -MESES_VENTANA);
const hoyLocal = () => new Date().toLocaleDateString('sv-SE');
const enHorario = () => { const h = new Date().getHours(); return h >= HORA && h < HORA + 3; };
const renglones = () => { let n = 0; for (const b of meses.values()) n += b.n; return n; };
const bytes = () => { let n = 0; for (const b of meses.values()) for (const [k] of COLS) n += b[k].byteLength; return n; };

// ── Consultas al DW ────────────────────────────────────────────────────────
async function leerMaestro() {
  const m = MAESTRO.columnas, x = MAESTRO_EXTRA;
  const pool = await getPool();
  const r = (await pool.request().query(`
    SELECT CAST(${m.producto} AS bigint) AS id, MAX(${x.descripcion}) AS d, MAX(${x.laboratorio}) AS l, MAX(${x.marca}) AS m,
           MAX(${m.udn}) AS n, MAX(${m.clase}) AS c
    FROM ${MAESTRO.nombre} GROUP BY CAST(${m.producto} AS bigint)`)).recordset;
  maestro = new Map(r.map(f => [String(f.id), { d: limpio(f.d), l: limpio(f.l), m: limpio(f.m), n: limpio(f.n), c: limpio(f.c) }]));
  estado.maestroLeido = new Date().toISOString();
}

// Bloque que crece de a pedazos mientras llegan los renglones (no se sabe cuantos son).
function bloqueNuevo(cap) {
  const b = { n: 0, cap };
  for (const [k, T] of COLS) b[k] = new T(cap);
  return b;
}
function agrandar(b) {
  const cap = Math.ceil(b.cap * 1.5);
  for (const [k, T] of COLS) { const a = new T(cap); a.set(b[k]); b[k] = a; }
  b.cap = cap;
}
function ajustar(b) { // deja cada columna del largo justo
  for (const [k, T] of COLS) b[k] = new T(b[k].subarray(0, b.n));
  delete b.cap;
  return b;
}

// Un mes (desde el 1 hasta fin, inclusive), sumado por producto en el DW, leido renglon a renglon.
async function leerMes(mes, fin) {
  const pool = await getPool();
  return new Promise((ok, mal) => {
    const req = pool.request();
    req.stream = true;
    req.input('d0', sql.VarChar(8), (mes + '-01').replace(/-/g, ''))
      .input('d1', sql.VarChar(8), U.sumarDias(fin, 1).replace(/-/g, ''));
    req.query(`
      SELECT DAY(b.Fecha) AS dia, b.Sucursal AS suc, b.Origen AS orig, ISNULL(b.Canal, '') AS canal, b.Producto AS prod,
             SUM(b.Unidades) AS u, SUM(b.Venta) AS v
      FROM (${base([['d0', 'd1']], [['producto', 'Producto', 'bigint']])}) b
      GROUP BY DAY(b.Fecha), b.Sucursal, b.Origen, ISNULL(b.Canal, ''), b.Producto
      OPTION (RECOMPILE)`);
    const b = bloqueNuevo(2000000);
    req.on('row', f => {
      if (b.n === b.cap) agrandar(b);
      const i = b.n++;
      b.dia[i] = f.dia; b.suc[i] = codigo('suc', f.suc); b.orig[i] = codigo('orig', f.orig); b.canal[i] = codigo('canal', f.canal);
      b.prod[i] = codigo('prod', f.prod == null ? '' : String(f.prod));
      b.u[i] = Number(f.u) || 0; b.v[i] = Number(f.v) || 0;
    });
    req.on('error', mal);
    req.on('done', () => ok(ajustar(b)));
  });
}

// Relee los meses de d0 a d1 (sin aplicar todavia).
async function releer(d0, d1, avisar) {
  const nuevos = new Map();
  for (let m = d0.slice(0, 8) + '01'; m <= d1; m = U.sumarMeses(m, 1)) {
    const mes = m.slice(0, 7), fin = U.finDeMes(m) < d1 ? U.finDeMes(m) : d1;
    estado.progreso = mes;
    const t = Date.now();
    nuevos.set(mes, await leerMes(mes, fin));
    if (avisar) console.log(`Memoria de productos: ${mes} cargado en ${((Date.now() - t) / 1000).toFixed(1)} s (${nuevos.get(mes).n} renglones)`);
  }
  return nuevos;
}

// ── Disco (comprimido) ─────────────────────────────────────────────────────
// AAAA-MM.bin.gz = las columnas del mes, en el orden de COLS. dic.json.gz = estado, diccionario,
// cantidad de renglones de cada mes y maestro. Se escribe primero cada mes y al final dic.json.gz:
// si se corta a mitad, la copia vieja sigue siendo coherente (los codigos solo crecen).
const archivoMes = mes => path.join(DIR, mes + '.bin.gz');
async function guardar(cambiados) {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    for (const mes of cambiados) {
      const b = meses.get(mes);
      if (!b) continue;
      const crudo = Buffer.concat(COLS.map(([k]) => Buffer.from(b[k].buffer, b[k].byteOffset, b[k].byteLength)));
      const tmp = archivoMes(mes) + '.tmp';
      fs.writeFileSync(tmp, await gzip(crudo, { level: 6 }));
      fs.renameSync(tmp, archivoMes(mes));
    }
    const cab = {
      formato: FORMATO, desde: estado.desde, hasta: estado.hasta, actualizada: estado.actualizada, noche: estado.noche, mes13: estado.mes13, carga: estado.carga,
      maestroLeido: estado.maestroLeido, dic, meses: [...meses.entries()].map(([mes, b]) => [mes, b.n]), maestro: [...maestro.entries()]
    };
    const tmp = path.join(DIR, 'dic.json.gz.tmp');
    fs.writeFileSync(tmp, await gzip(Buffer.from(JSON.stringify(cab))));
    fs.renameSync(tmp, path.join(DIR, 'dic.json.gz'));
    // Meses que salieron de la ventana.
    for (const f of fs.readdirSync(DIR)) {
      const m = /^(\d{4}-\d{2})\.bin\.gz$/.exec(f);
      if (m && !meses.has(m[1])) fs.unlinkSync(path.join(DIR, f));
    }
  } catch (e) { console.error('Memoria de productos: no se pudo guardar en disco:', e.message); }
}

function cargarDeDisco() {
  if (!PRENDIDA) return;
  try {
    const t = Date.now();
    const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, 'dic.json.gz'))).toString('utf8'));
    if (d.formato !== FORMATO) { console.log('Memoria de productos: copia en disco de otro formato, se descarta'); return; }
    for (const k of Object.keys(dic)) for (const v of d.dic[k]) codigo(k, v);
    const nuevos = new Map();
    for (const [mes, n] of d.meses) {
      const buf = zlib.gunzipSync(fs.readFileSync(archivoMes(mes)));
      const b = { n };
      let off = 0;
      for (const [k, T] of COLS) {
        const lb = n * T.BYTES_PER_ELEMENT;
        b[k] = new T(n); new Uint8Array(b[k].buffer).set(buf.subarray(off, off + lb)); // copia: queda alineado
        off += lb;
      }
      if (off !== buf.length) throw new Error(`el mes ${mes} no tiene el largo esperado`);
      nuevos.set(mes, b);
    }
    meses = nuevos;
    maestro = new Map(d.maestro || []);
    Object.assign(estado, { desde: d.desde, hasta: d.hasta, actualizada: d.actualizada, noche: d.noche || null, mes13: d.mes13 || null, carga: d.carga || null, maestroLeido: d.maestroLeido || null, lista: true });
    console.log(`Memoria de productos: copia en disco cargada (${estado.desde} a ${estado.hasta}, ${renglones()} renglones, ${(bytes() / 1048576).toFixed(0)} MB, en ${((Date.now() - t) / 1000).toFixed(1)} s)`);
  } catch (e) {
    console.log(e.code === 'ENOENT' ? 'Memoria de productos: sin copia en disco, se arma desde el DW' : 'Memoria de productos: no se pudo leer la copia en disco: ' + e.message);
  }
}

// ── Mantenimiento ──────────────────────────────────────────────────────────
// Aplica los meses releidos (todo = reemplaza la memoria), saca lo anterior a la ventana y guarda.
async function aplicar(nuevos, desde, hasta, todo) {
  if (todo) meses = nuevos; else for (const [m, b] of nuevos) meses.set(m, b);
  for (const m of [...meses.keys()]) if (m < desde.slice(0, 7)) meses.delete(m);
  const fin = todo || !estado.hasta ? hasta : [estado.hasta, hasta].sort()[1];
  Object.assign(estado, { desde, hasta: fin, actualizada: new Date().toISOString(), lista: true });
  await guardar([...nuevos.keys()]);
}

// Lo llama el precalentado de index.js, despues de la memoria de unidad de negocio, sin esperarla.
async function mantener(cerrado) {
  if (!PRENDIDA || estado.cargando || !cerrado) return;
  estado.cargando = true; estado.error = null;
  const t0 = Date.now();
  const seg = () => ((Date.now() - t0) / 1000).toFixed(1);
  try {
    // El maestro, una vez por dia (o si nunca se leyo).
    if (!maestro.size || !estado.maestroLeido || Date.now() - new Date(estado.maestroLeido).getTime() > MAESTRO_MS) {
      await leerMaestro();
      console.log(`Memoria de productos: maestro leido (${maestro.size} productos) en ${seg()} s`);
    }
    const desde = ventana(cerrado);
    // 1. Carga inicial (o si falta el comienzo de la ventana): todo.
    if (!estado.lista || estado.desde > desde) {
      await aplicar(await releer(desde, cerrado, true), desde, cerrado, true);
      console.log(`Memoria de productos lista: ${desde} a ${cerrado}, ${renglones()} renglones, ${(bytes() / 1048576).toFixed(0)} MB, en ${seg()} s`);
      return;
    }
    // 2. De noche: los ultimos MESES_NOCHE meses (MESES_MES una vez por mes) (el DW corrige meses hacia atras).
    const hoy = hoyLocal();
    if (enHorario() && estado.noche !== hoy) {
      const mes = hoy.slice(0, 7), n = estado.mes13 === mes ? MESES_NOCHE : MESES_MES;
      const d0 = [U.sumarMeses(cerrado.slice(0, 8) + '01', -(n - 1)), desde].sort()[1];
      const nuevos = await releer(d0, cerrado);
      estado.noche = hoy; estado.carga = new Date(t0).toISOString(); if (n === MESES_MES) estado.mes13 = mes;
      await aplicar(nuevos, desde, cerrado);
      console.log(`Memoria de productos: refresco de noche (${d0} a ${cerrado}) en ${seg()} s (${renglones()} renglones)`);
      return;
    }
    // 3. Si cerro un dia nuevo (o falta alguno) o termino una carga del DW: los meses de esos dias, enteros.
    // 21/12: despues de cada carga del DW (cargas.js), no cada hora.
    const vencida = cargas.pendiente(estado.carga);
    if (cerrado <= estado.hasta && !vencida) return;
    const hueco = U.sumarDias(estado.hasta, 1);
    const d0 = vencida ? [U.sumarDias(cerrado, -(DIAS_REFRESCO - 1)), hueco].sort()[0] : hueco;
    const nuevos = await releer(d0, cerrado);
    if (vencida) estado.carga = new Date(t0).toISOString();
    await aplicar(nuevos, desde, cerrado);
    console.log(`Memoria de productos ${vencida ? 'releida tras la carga del DW' + cargas.etiqueta() : 'actualizada'}: ${d0.slice(0, 7)} a ${cerrado} en ${seg()} s`);
  } catch (e) {
    estado.error = e.message;
    console.error('Memoria de productos: no se pudo cargar / actualizar (queda lo que habia):', e.message);
  } finally {
    estado.cargando = false; estado.progreso = null;
  }
}

// ── Calculo ────────────────────────────────────────────────────────────────
const cubre = (d0, d1) => estado.lista && d0 >= estado.desde && d1 <= estado.hasta;

// Mascara por codigo (1 = pasa) de los valores elegidos; null = todos.
function mascara(k, valores) {
  if (!valores) return null;
  const m = new Uint8Array(dic[k].length);
  for (const v of valores) { const i = idx[k].get(String(v)); if (i !== undefined) m[i] = 1; }
  return m;
}
// Dias del mes (1..31) que caen entre a y b; null = ninguno.
function tramo(mes, a, b) {
  const ini = mes + '-01', fin = U.finDeMes(ini);
  if (b < ini || a > fin) return null;
  return [a <= ini ? 1 : Number(a.slice(8)), b >= fin ? 31 : Number(b.slice(8))];
}

// Recorre los renglones de los periodos que pasan los filtros. periodos = [[d0, d1], ...]
// (inclusive); sel = { origen, sucursal, canal, producto } con listas de textos (null = todos).
// fn(p, b, i, mes) por cada renglon i del bloque b (del mes 'AAAA-MM') que cae en el periodo p.
// false si no cubre algun periodo.
function recorrer(periodos, sel, fn) {
  if (!periodos.every(([a, b]) => cubre(a, b))) return false;
  const mOrig = mascara('orig', sel.origen), mSuc = mascara('suc', sel.sucursal), mCanal = mascara('canal', sel.canal);
  const mProd = mascara('prod', sel.producto);
  for (const [mes, b] of meses) {
    const tr = periodos.map(([a, z]) => tramo(mes, a, z));
    if (tr.every(t => !t)) continue;
    for (let i = 0; i < b.n; i++) {
      if ((mProd && !mProd[b.prod[i]]) || (mSuc && !mSuc[b.suc[i]]) || (mOrig && !mOrig[b.orig[i]]) || (mCanal && !mCanal[b.canal[i]])) continue;
      const d = b.dia[i];
      for (let p = 0; p < tr.length; p++) { const t = tr[p]; if (t && d >= t[0] && d <= t[1]) fn(p, b, i, mes); }
    }
  }
  return true;
}

// Unidades y venta por producto: { u: [Float64Array por periodo], v: [...] } indexado por codigo de
// producto (ver producto()), o null si la memoria no cubre algun periodo.
function porProducto(periodos, sel) {
  const np = dic.prod.length;
  const u = periodos.map(() => new Float64Array(np)), v = periodos.map(() => new Float64Array(np));
  const ok = recorrer(periodos, sel, (p, b, i) => { u[p][b.prod[i]] += b.u[i]; v[p][b.prod[i]] += b.v[i]; });
  return ok ? { u, v } : null;
}

// Datos del maestro de un producto (por codigo de la memoria). Los que no estan en el maestro
// van como en el Power BI: «(sin descripción)», «SIN LABORATORIO», «NO CATEGORIZADO».
function producto(c) {
  const id = dic.prod[c], m = maestro.get(id) || {};
  return { id, descripcion: m.d || SIN_DESC, laboratorio: m.l || SIN_LAB, marca: m.m || null,
    unidad: m.n || SIN_UDN, clase: m.c || SIN_CLASE, sinDescripcion: !m.d };
}
const codigoDe = id => idx.prod.get(String(id));   // undefined si nunca vendio en la ventana
const sucursalDe = c => dic.suc[c];

const lista = () => estado.lista;
const resumen = () => ({ ...estado, prendida: PRENDIDA, renglones: renglones(), mb: Math.round(bytes() / 1048576), productos: dic.prod.length, maestro: maestro.size });

module.exports = { cargarDeDisco, mantener, cubre, recorrer, porProducto, producto, codigoDe, sucursalDe, lista, resumen, SIN_LAB };
