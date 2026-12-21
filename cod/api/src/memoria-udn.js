const fs = require('fs');
const path = require('path');
const { getPool, sql } = require('./db');
const { MAESTRO, KIOSCO, base } = require('./fuentes');
const { util: U } = require('./ventas');
const cargas = require('./cargas');

// Memoria de unidad de negocio (07/12/2026), para Categorias. Copiada de la del Tablero Gerencial
// (src/memoria-udn.js, validada alli contra el DW clase por clase) y adaptada:
//   - Renglon = dia x farmacia x origen x canal x clase, con unidades y venta. La unidad de negocio
//     sale de sumar sus clases (hay clases en mas de una unidad de negocio: se guarda el par
//     "UNIDAD|CLASE"). Los productos que no estan en el maestro van a "NO CATEGORIZADO", como en
//     el Power BI.
//   - Sin las columnas de obra social del Gerencial (el General todavia no las usa).
//   - Ventana: 24 meses antes del mes del ultimo dia cerrado (los 12 meses que muestra Categorias y
//     los 12 del año anterior, con un mes de margen).
//   - APARTE de la memoria de totales (memoria.js): si esta falla o se esta armando, el resto del
//     tablero sigue igual y solo Categorias avisa que se esta cargando.
//   - En columnas (un bloque por mes) y en disco binario (MEMORIA_UDN_ARCHIVO).
// Carga: al arrancar, del disco; si no hay, mes por mes desde el DW (~100 mil renglones y ~15 s por
// mes, medido en el Gerencial). Actualizacion, como memoria.js (la llama el precalentado, sin
// esperarla): los dias que falten; despues de cada carga del DW (21/12, antes cada hora), los meses de los ultimos 7 dias; de noche, los ultimos
// 6 meses (13 una vez por mes). Se relee y recien al final se reemplaza: si el DW falla a mitad, queda lo que habia.
// MEMORIA_UDN=no la apaga.

const PRENDIDA = (process.env.MEMORIA_UDN || 'si') !== 'no';
const MESES_VENTANA = 24;
const DIAS_REFRESCO = 7;
const HORA = Number(process.env.MEMORIA_HORA || 4);
// De noche (21/12, como el Gerencial): los ultimos MEMORIA_MESES meses (6); la primera noche de cada
// mes (o la primera despues de un arranque sin ese dato), MESES_MES (13), para tomar correcciones
// viejas del DW (migracion de Lider a Plex). Cada carga del DW ya relee sus ultimos dias.
const MESES_NOCHE = Number(process.env.MEMORIA_MESES) || 6, MESES_MES = 13;
const FORMATO = 1; // 1 (07/12): primera version (sin las farmacias administrativas, EXCLUIDAS de fuentes.js)
const ARCHIVO = process.env.MEMORIA_UDN_ARCHIVO || path.join(__dirname, '..', 'datos', 'memoria-udn.bin');
const SIN_UDN = 'NO CATEGORIZADO', SIN_CLASE = '(sin clase)'; // como el mock y el front

// Columnas de cada bloque (un mes): dia del mes, codigos (ver dic) y medidas.
const COLS = [['dia', Uint8Array], ['suc', Uint16Array], ['orig', Uint8Array], ['canal', Uint8Array], ['clase', Uint16Array],
  ['u', Float32Array], ['v', Float64Array]];

const estado = { lista: false, desde: null, hasta: null, actualizada: null, cargando: false, progreso: null, error: null, noche: null };
let meses = new Map();                                    // 'AAAA-MM' -> { n, dia, suc, ... }
const dic = { suc: [], orig: [], canal: [], clase: [] };  // indice -> texto
const idx = { suc: new Map(), orig: new Map(), canal: new Map(), clase: new Map() };
const codigo = (k, v) => {
  const t = v == null ? '' : String(v);
  if (!idx[k].has(t)) { idx[k].set(t, dic[k].length); dic[k].push(t); }
  return idx[k].get(t);
};
const limpio = t => String(t == null ? '' : t).trim().replace(/\s+/g, ' ');

const ventana = cerrado => U.sumarMeses(cerrado.slice(0, 8) + '01', -MESES_VENTANA);
const hoyLocal = () => new Date().toLocaleDateString('sv-SE');
const enHorario = () => { const h = new Date().getHours(); return h >= HORA && h < HORA + 3; };
const renglones = () => { let n = 0; for (const b of meses.values()) n += b.n; return n; };
const bytes = () => { let n = 0; for (const b of meses.values()) for (const [k] of COLS) n += b[k].byteLength; return n; };

// ── Consulta al DW ─────────────────────────────────────────────────────────
// Un mes (desde el 1 hasta fin, inclusive), agrupado por clase en el DW.
async function leerMes(mes, fin) {
  const m = MAESTRO.columnas;
  const pool = await getPool();
  const r = (await pool.request()
    .input('d0', sql.VarChar(8), (mes + '-01').replace(/-/g, ''))
    .input('d1', sql.VarChar(8), U.sumarDias(fin, 1).replace(/-/g, ''))
    .query(`
      SELECT DAY(b.Fecha) AS dia, b.Sucursal AS suc, b.Origen AS orig, ISNULL(b.Canal, '') AS canal,
             mp.udn, mp.clase, SUM(b.Unidades) AS u, SUM(b.Venta) AS v
      FROM (${base([['d0', 'd1']], [['producto', 'Producto', 'bigint']])}) b
      LEFT JOIN (SELECT CAST(${m.producto} AS bigint) AS id, MAX(${m.udn}) AS udn, MAX(${m.clase}) AS clase
                 FROM ${MAESTRO.nombre} GROUP BY CAST(${m.producto} AS bigint)) mp ON mp.id = b.Producto
      GROUP BY DAY(b.Fecha), b.Sucursal, b.Origen, ISNULL(b.Canal, ''), mp.udn, mp.clase
      OPTION (RECOMPILE)`)).recordset;
  const n = r.length;
  const b = { n };
  for (const [k, T] of COLS) b[k] = new T(n);
  for (let i = 0; i < n; i++) {
    const f = r[i];
    b.dia[i] = f.dia; b.suc[i] = codigo('suc', f.suc); b.orig[i] = codigo('orig', f.orig); b.canal[i] = codigo('canal', f.canal);
    b.clase[i] = codigo('clase', `${limpio(f.udn) || SIN_UDN}|${limpio(f.clase) || SIN_CLASE}`);
    b.u[i] = Number(f.u) || 0; b.v[i] = Number(f.v) || 0;
  }
  return b;
}

// Relee los meses de d0 a d1 (sin aplicar todavia).
async function releer(d0, d1, avisar) {
  const nuevos = new Map();
  for (let m = d0.slice(0, 8) + '01'; m <= d1; m = U.sumarMeses(m, 1)) {
    const mes = m.slice(0, 7), fin = U.finDeMes(m) < d1 ? U.finDeMes(m) : d1;
    estado.progreso = mes;
    const t = Date.now();
    nuevos.set(mes, await leerMes(mes, fin));
    if (avisar) console.log(`Memoria UdN: ${mes} cargado en ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
  return nuevos;
}

// ── Disco ──────────────────────────────────────────────────────────────────
// [4 bytes: largo del encabezado][encabezado JSON][columnas de cada mes, en orden]
function guardar() {
  try {
    fs.mkdirSync(path.dirname(ARCHIVO), { recursive: true });
    const lista = [...meses.entries()].sort(([a], [b]) => a.localeCompare(b));
    const cab = Buffer.from(JSON.stringify({
      formato: FORMATO, maestro: MAESTRO.nombre, desde: estado.desde, hasta: estado.hasta, actualizada: estado.actualizada, noche: estado.noche, mes13: estado.mes13, carga: estado.carga,
      dic, meses: lista.map(([mes, b]) => [mes, b.n])
    }));
    const largo = Buffer.alloc(4); largo.writeUInt32LE(cab.length);
    const partes = [largo, cab];
    for (const [, b] of lista) for (const [k] of COLS) partes.push(Buffer.from(b[k].buffer, b[k].byteOffset, b[k].byteLength));
    const tmp = ARCHIVO + '.tmp';
    fs.writeFileSync(tmp, Buffer.concat(partes));
    fs.renameSync(tmp, ARCHIVO);
  } catch (e) { console.error('Memoria UdN: no se pudo guardar en disco:', e.message); }
}

function cargarDeDisco() {
  if (!PRENDIDA) return;
  try {
    const buf = fs.readFileSync(ARCHIVO);
    const largo = buf.readUInt32LE(0);
    const d = JSON.parse(buf.subarray(4, 4 + largo).toString('utf8'));
    if (d.formato !== FORMATO) { console.log('Memoria UdN: copia en disco de otro formato, se descarta'); return; }
    // Armada con otro maestro de productos (las clases cambian): se descarta y se rearma.
    if (d.maestro !== MAESTRO.nombre) { console.log(`Memoria UdN: copia en disco de otro maestro (${d.maestro}), se descarta`); return; }
    for (const k of Object.keys(dic)) for (const v of d.dic[k]) codigo(k, v);
    let off = 4 + largo;
    const nuevos = new Map();
    for (const [mes, n] of d.meses) {
      const b = { n };
      for (const [k, T] of COLS) {
        const lb = n * T.BYTES_PER_ELEMENT;
        b[k] = new T(n); new Uint8Array(b[k].buffer).set(buf.subarray(off, off + lb)); // copia: queda alineado
        off += lb;
      }
      nuevos.set(mes, b);
    }
    meses = nuevos;
    Object.assign(estado, { desde: d.desde, hasta: d.hasta, actualizada: d.actualizada, noche: d.noche || null, mes13: d.mes13 || null, carga: d.carga || null, lista: true });
    console.log(`Memoria UdN: copia en disco cargada (${estado.desde} a ${estado.hasta}, ${renglones()} renglones, ${(bytes() / 1048576).toFixed(0)} MB)`);
  } catch (e) {
    console.log(e.code === 'ENOENT' ? 'Memoria UdN: sin copia en disco, se arma desde el DW' : 'Memoria UdN: no se pudo leer la copia en disco: ' + e.message);
  }
}

// ── Mantenimiento ──────────────────────────────────────────────────────────
// Aplica los meses releidos (todo = reemplaza la memoria), saca lo anterior a la ventana y guarda.
function aplicar(nuevos, desde, hasta, todo) {
  if (todo) meses = nuevos; else for (const [m, b] of nuevos) meses.set(m, b);
  for (const m of [...meses.keys()]) if (m < desde.slice(0, 7)) meses.delete(m);
  const fin = todo || !estado.hasta ? hasta : [estado.hasta, hasta].sort()[1];
  Object.assign(estado, { desde, hasta: fin, actualizada: new Date().toISOString(), lista: true });
  guardar();
}

// Lo llama el precalentado de index.js, despues de la memoria de totales, sin esperarla.
async function mantener(cerrado) {
  if (!PRENDIDA || estado.cargando || !cerrado) return;
  estado.cargando = true; estado.error = null;
  const t0 = Date.now();
  const seg = () => ((Date.now() - t0) / 1000).toFixed(1);
  try {
    const desde = ventana(cerrado);
    // 1. Carga inicial (o si falta el comienzo de la ventana): todo.
    if (!estado.lista || estado.desde > desde) {
      aplicar(await releer(desde, cerrado, true), desde, cerrado, true);
      console.log(`Memoria UdN lista: ${desde} a ${cerrado}, ${renglones()} renglones, ${(bytes() / 1048576).toFixed(0)} MB, en ${seg()} s`);
      return;
    }
    // 2. De noche: los ultimos MESES_NOCHE meses (MESES_MES una vez por mes) (el DW corrige meses hacia atras).
    const hoy = hoyLocal();
    if (enHorario() && estado.noche !== hoy) {
      const mes = hoy.slice(0, 7), n = estado.mes13 === mes ? MESES_NOCHE : MESES_MES;
      const d0 = [U.sumarMeses(cerrado.slice(0, 8) + '01', -(n - 1)), desde].sort()[1];
      const nuevos = await releer(d0, cerrado);
      estado.noche = hoy; estado.carga = new Date(t0).toISOString(); if (n === MESES_MES) estado.mes13 = mes;
      aplicar(nuevos, desde, cerrado);
      console.log(`Memoria UdN: refresco de noche (${d0} a ${cerrado}) en ${seg()} s (${renglones()} renglones)`);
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
    aplicar(nuevos, desde, cerrado);
    console.log(`Memoria UdN ${vencida ? 'releida tras la carga del DW' + cargas.etiqueta() : 'actualizada'}: ${d0.slice(0, 7)} a ${cerrado} en ${seg()} s`);
  } catch (e) {
    estado.error = e.message;
    console.error('Memoria UdN: no se pudo cargar / actualizar (queda lo que habia):', e.message);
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

// Unidades y venta por clase. periodos = [[d0, d1], ...] (inclusive); sel = { origen, sucursal,
// canal } con listas de textos (null = todos). Devuelve { clases: ['UNIDAD|CLASE', ...],
// u: [Float64Array por periodo], v: [...] }, o null si la memoria no cubre algun periodo.
function porClase(periodos, sel) {
  if (!periodos.every(([a, b]) => cubre(a, b))) return null;
  const mOrig = mascara('orig', sel.origen), mSuc = mascara('suc', sel.sucursal), mCanal = mascara('canal', sel.canal);
  const nc = dic.clase.length;
  const u = periodos.map(() => new Float64Array(nc)), v = periodos.map(() => new Float64Array(nc));
  for (const [mes, b] of meses) {
    const tr = periodos.map(([a, z]) => tramo(mes, a, z));
    if (tr.every(t => !t)) continue;
    for (let i = 0; i < b.n; i++) {
      if ((mSuc && !mSuc[b.suc[i]]) || (mOrig && !mOrig[b.orig[i]]) || (mCanal && !mCanal[b.canal[i]])) continue;
      const d = b.dia[i];
      for (let p = 0; p < tr.length; p++) {
        const t = tr[p];
        if (t && d >= t[0] && d <= t[1]) { u[p][b.clase[i]] += b.u[i]; v[p][b.clase[i]] += b.v[i]; }
      }
    }
  }
  return { clases: dic.clase.slice(), u, v };
}

// Por farmacia y clase (10/12, Cumplimiento): un periodo [d0, d1]. sinKiosco: saca las UNIDADES de
// KIOSCO.udn en los origenes de la regla (como la memoria de totales). Devuelve { clases, sucursales,
// u, v } con u y v = Float64Array(sucursales x clases) (indice s * clases.length + c), o null si la
// memoria no cubre el periodo.
function porSucursalYClase([a, z], sel, sinKiosco) {
  if (!cubre(a, z)) return null;
  const mOrig = mascara('orig', sel.origen), mSuc = mascara('suc', sel.sucursal), mCanal = mascara('canal', sel.canal);
  const nc = dic.clase.length, ns = dic.suc.length;
  const kClase = new Uint8Array(nc), kOrig = new Uint8Array(dic.orig.length);
  if (sinKiosco) {
    dic.clase.forEach((t, c) => { if (t.split('|')[0] === KIOSCO.udn) kClase[c] = 1; });
    dic.orig.forEach((t, o) => { if (KIOSCO.origenes.includes(t)) kOrig[o] = 1; });
  }
  const u = new Float64Array(ns * nc), v = new Float64Array(ns * nc);
  for (const [mes, b] of meses) {
    const t = tramo(mes, a, z);
    if (!t) continue;
    for (let i = 0; i < b.n; i++) {
      const d = b.dia[i];
      if (d < t[0] || d > t[1]) continue;
      if ((mSuc && !mSuc[b.suc[i]]) || (mOrig && !mOrig[b.orig[i]]) || (mCanal && !mCanal[b.canal[i]])) continue;
      const k = b.suc[i] * nc + b.clase[i];
      if (!(kClase[b.clase[i]] && kOrig[b.orig[i]])) u[k] += b.u[i];
      v[k] += b.v[i];
    }
  }
  return { clases: dic.clase.slice(), sucursales: dic.suc.slice(), u, v };
}

const lista = () => estado.lista;
const resumen = () => ({ ...estado, prendida: PRENDIDA, maestro: MAESTRO.nombre, renglones: renglones(), mb: Math.round(bytes() / 1048576) });

module.exports = { cargarDeDisco, mantener, cubre, porClase, porSucursalYClase, lista, resumen, SIN_UDN };
