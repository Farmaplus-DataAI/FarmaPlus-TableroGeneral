const fs = require('fs');
const path = require('path');
const { getPool, sql } = require('./db');
const { base, MAESTRO, KIOSCO } = require('./fuentes');
const { util: U } = require('./ventas');
const cargas = require('./cargas');

// "Totales por dia" en memoria (01/12/2026), como el Tablero Gerencial (cod/api/src/memoria.js).
// En vez de recorrer en el DW millones de lineas de ticket en cada pedido, el servidor guarda
// los totales por dia x farmacia x origen x canal (unidades, venta, tickets) y calcula las
// tarjetas, el evolutivo y las variaciones sumando esa tabla: cualquier filtro, en milisegundos
// y sin tocar el DW.
//
// Tickets: distintos por dia + farmacia (el numero de ticket se repite entre farmacias de
// Lider), sin notas de credito (Tipo = 'NC'). Es la regla del Gerencial, validada contra el DW.
// Kiosco (01/12): cada fila guarda tambien las unidades de kiosco (unidad de negocio KIOSCO.udn
// del maestro), para poder mostrar unidades S/K sin volver al DW.
//
// Carga: al arrancar, desde la copia en disco; si no hay, mes por mes desde MEMORIA_DESDE
// (por defecto 2023-01-01: alcanza para 2 años de dias y su año anterior). Mientras se arma,
// las pantallas que dependen de ella avisan que se estan cargando los datos.
// Actualizacion (la llama el precalentado de index.js):
//   - siempre: los dias que falten (cerro uno nuevo o el servidor estuvo parado);
//   - despues de cada carga del DW (21/12, cargas.js; antes cada hora): los ultimos 7 dias (el DW corrige dias recientes);
//   - de noche (entre MEMORIA_HORA y 3 h despues): los ultimos 6 meses, 13 una vez por mes (el DW corrige meses
//     hacia atras con la migracion de Lider a Plex).
// Los dias releidos REEMPLAZAN a los que habia; si el DW falla a mitad, queda lo que habia.

const VENTANA = process.env.MEMORIA_DESDE || '2023-01-01';
const DIAS_REFRESCO = 7;
const HORA = Number(process.env.MEMORIA_HORA || 4);
// De noche (21/12, como el Gerencial): los ultimos MEMORIA_MESES meses (6); la primera noche de cada
// mes (o la primera despues de un arranque sin ese dato), MESES_MES (13), para tomar correcciones
// viejas del DW (migracion de Lider a Plex). Cada carga del DW ya relee sus ultimos dias.
const MESES_NOCHE = Number(process.env.MEMORIA_MESES) || 6, MESES_MES = 13;
const FORMATO = 3; // 2 (01/12): + unidades de kiosco. 3 (03/12): sin las farmacias administrativas (EXCLUIDAS de fuentes.js). Al cambiar, la copia en disco se descarta y se rearma
const ARCHIVO = process.env.MEMORIA_ARCHIVO || path.join(__dirname, '..', 'datos', 'memoria.json');

// Columnas de cada fila guardada: indices de farmacia, origen y canal (ver dic) y las medidas.
const F = { SUC: 0, ORIG: 1, CANAL: 2, U: 3, V: 4, T: 5, K: 6 }; // K = unidades de kiosco

const estado = { lista: false, desde: null, hasta: null, actualizada: null, cargando: false, progreso: null, error: null, noche: null };
let dias = new Map();                         // 'AAAA-MM-DD' -> [filas]
const dic = { suc: [], orig: [], canal: [] }; // indice -> texto
const idx = { suc: new Map(), orig: new Map(), canal: new Map() };
const codigo = (k, v) => {
  const t = v == null ? '' : String(v);
  if (!idx[k].has(t)) { idx[k].set(t, dic[k].length); dic[k].push(t); }
  return idx[k].get(t);
};

// ── Consulta al DW ─────────────────────────────────────────────────────────
// Lista de productos de kiosco (10/12): se lee UNA vez por carga o refresco y se pasa a cada mes como
// tabla de numeros, en vez de cruzar el maestro en cada mes. Medido en pre con diag/velocidad-memoria.js
// (nov-2026): 17,0 s -> 1,8 s por mes, mismas 4.345 filas y mismos valores; carga completa ~13 min ->
// ~1,4 min. null si no se pudo leer: entonces cada mes cruza el maestro como antes.
async function listaKiosco() {
  try {
    const mc = MAESTRO.columnas;
    const r = await (await getPool()).request().input('kiosco', sql.NVarChar(100), KIOSCO.udn).query(`
      SELECT DISTINCT CAST(${mc.producto} AS bigint) AS producto FROM ${MAESTRO.nombre}
      WHERE ${mc.udn} = @kiosco AND ${mc.producto} IS NOT NULL`);
    return r.recordset.map(x => String(x.producto)).filter(x => /^-?\d+$/.test(x));   // solo numeros: van dentro del SQL
  } catch (e) {
    console.error('Memoria: no se pudo leer la lista de kiosco, se cruza el maestro en cada mes:', e.message);
    return null;
  }
}
// Lista como tabla, de a 1000 por VALUES (limite del constructor de filas).
function tablaDeNumeros(ids) {
  if (!ids.length) return '(SELECT CAST(NULL AS bigint) AS producto WHERE 1 = 0)';
  const partes = [];
  for (let i = 0; i < ids.length; i += 1000) partes.push(`SELECT producto FROM (VALUES ${ids.slice(i, i + 1000).map(x => `(${x})`).join(',')}) v(producto)`);
  return `(${partes.join(' UNION ALL ')})`;
}
async function leerRango(d0, d1, kiosco) {
  if (kiosco === undefined) kiosco = await listaKiosco();
  const pool = await getPool();
  const mc = MAESTRO.columnas;
  const cruce = kiosco
    ? tablaDeNumeros(kiosco)
    // Sin lista: solo los productos de kiosco (~1.300) del maestro, en cada mes (mas lento).
    : `(SELECT DISTINCT CAST(${mc.producto} AS bigint) AS producto FROM ${MAESTRO.nombre} WHERE ${mc.udn} = @kiosco)`;
  const r = await pool.request()
    .input('m0', sql.VarChar(8), d0.replace(/-/g, ''))
    .input('m1', sql.VarChar(8), U.sumarDias(d1, 1).replace(/-/g, ''))
    .input('kiosco', sql.NVarChar(100), KIOSCO.udn)
    .query(`
      SELECT CONVERT(varchar(10), b.Fecha, 23) AS fecha, b.Sucursal AS sucursal, b.Origen AS origen,
             ISNULL(b.Canal, '') AS canal,
             SUM(b.Unidades) AS u, SUM(b.Venta) AS v,
             COUNT(DISTINCT CASE WHEN ISNULL(b.Tipo, '') <> 'NC' THEN b.Ticket END) AS t,
             SUM(CASE WHEN k.producto IS NOT NULL THEN b.Unidades ELSE 0 END) AS k
      FROM (
        ${base([['m0', 'm1']], [['producto', 'Producto', 'bigint']])}
      ) b
      LEFT JOIN ${cruce} k ON k.producto = b.Producto
      GROUP BY b.Fecha, b.Sucursal, b.Origen, ISNULL(b.Canal, '')
      OPTION (RECOMPILE)
    `);
  const n = x => Math.round((Number(x) || 0) * 100) / 100;
  const nuevos = new Map();
  for (let d = d0; d <= d1; d = U.sumarDias(d, 1)) nuevos.set(d, []);
  for (const f of r.recordset) {
    const fila = [codigo('suc', f.sucursal), codigo('orig', f.origen), codigo('canal', f.canal), n(f.u), n(f.v), Number(f.t) || 0, n(f.k)];
    (nuevos.get(f.fecha) || nuevos.set(f.fecha, []).get(f.fecha)).push(fila);
  }
  return nuevos;
}

// ── Disco ──────────────────────────────────────────────────────────────────
function guardar() {
  try {
    fs.mkdirSync(path.dirname(ARCHIVO), { recursive: true });
    const tmp = ARCHIVO + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ formato: FORMATO, ventana: VENTANA, ...estado, cargando: false, progreso: null, dic, dias: [...dias.entries()] }));
    fs.renameSync(tmp, ARCHIVO); // se reemplaza de una vez: nunca queda un archivo a medias
  } catch (e) { console.error('Memoria: no se pudo guardar en disco:', e.message); }
}
function cargarDeDisco() {
  try {
    const d = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));
    if (d.formato !== FORMATO || d.ventana !== VENTANA) { console.log('Memoria: copia en disco de otro formato o ventana, se descarta'); return; }
    for (const k of Object.keys(dic)) for (const v of d.dic[k]) codigo(k, v);
    dias = new Map(d.dias);
    Object.assign(estado, { desde: d.desde, hasta: d.hasta, actualizada: d.actualizada, noche: d.noche || null, mes13: d.mes13 || null, carga: d.carga || null, lista: true });
    console.log(`Memoria: copia en disco cargada (${estado.desde} a ${estado.hasta}, ${filas()} filas)`);
  } catch (e) {
    console.log(e.code === 'ENOENT' ? 'Memoria: sin copia en disco, se arma desde el DW' : 'Memoria: no se pudo leer la copia en disco: ' + e.message);
  }
}
const filas = () => { let n = 0; for (const f of dias.values()) n += f.length; return n; };

// ── Mantenimiento ──────────────────────────────────────────────────────────
async function releer(d0, d1, avisar) {
  const nuevo = new Map();
  const kiosco = await listaKiosco();   // una vez para todos los meses
  for (let m = d0; m <= d1; m = U.sumarMeses(m.slice(0, 8) + '01', 1)) {
    const fin = U.finDeMes(m) < d1 ? U.finDeMes(m) : d1;
    estado.progreso = m.slice(0, 7);
    const t = Date.now();
    for (const [d, f] of await leerRango(m, fin, kiosco)) nuevo.set(d, f);
    if (avisar) console.log(`Memoria: ${m.slice(0, 7)} cargado en ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
  return nuevo;
}
function aplicar(nuevos, hasta, todo) {
  if (todo) dias = nuevos; else for (const [d, f] of nuevos) dias.set(d, f);
  for (const d of [...dias.keys()]) if (d < VENTANA) dias.delete(d);
  const fin = todo || !estado.hasta ? hasta : [estado.hasta, hasta].sort()[1];
  Object.assign(estado, { desde: VENTANA, hasta: fin, actualizada: new Date().toISOString(), lista: true });
  guardar();
}
const hoyLocal = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD con el TZ del contenedor
const enHorario = () => { const h = new Date().getHours(); return h >= HORA && h < HORA + 3; };

async function mantener(cerrado) {
  if (estado.cargando || !cerrado) return;
  estado.cargando = true; estado.error = null;
  const t0 = Date.now();
  const seg = () => ((Date.now() - t0) / 1000).toFixed(1);
  try {
    if (!estado.lista) {
      aplicar(await releer(VENTANA, cerrado, true), cerrado, true);
      console.log(`Memoria lista: ${VENTANA} a ${cerrado}, ${filas()} filas, en ${seg()} s`);
      return;
    }
    const hoy = hoyLocal();
    if (enHorario() && estado.noche !== hoy) {
      const mes = hoy.slice(0, 7), n = estado.mes13 === mes ? MESES_NOCHE : MESES_MES;
      const d0 = U.sumarMeses(cerrado.slice(0, 8) + '01', -(n - 1));
      const nuevos = await releer(d0, cerrado);
      estado.noche = hoy; estado.carga = new Date(t0).toISOString(); if (n === MESES_MES) estado.mes13 = mes;
      aplicar(nuevos, cerrado);
      console.log(`Memoria: refresco de noche (${d0} a ${cerrado}) en ${seg()} s`);
      return;
    }
    // 21/12: despues de cada carga del DW (cargas.js), no cada hora.
    const vencida = cargas.pendiente(estado.carga);
    if (cerrado <= estado.hasta && !vencida) return;
    const hueco = U.sumarDias(estado.hasta, 1);
    const d0 = vencida ? [U.sumarDias(cerrado, -(DIAS_REFRESCO - 1)), hueco].sort()[0] : hueco;
    const nuevos = await leerRango(d0, cerrado);
    if (vencida) estado.carga = new Date(t0).toISOString();
    aplicar(nuevos, cerrado);
    console.log(`Memoria ${vencida ? 'releida tras la carga del DW' + cargas.etiqueta() : 'actualizada'}: ${d0} a ${cerrado} en ${seg()} s (${filas()} filas)`);
  } catch (e) {
    estado.error = e.message;
    console.error('Memoria: no se pudo cargar / actualizar (queda lo que habia):', e.message);
  } finally {
    estado.cargando = false; estado.progreso = null;
  }
}

// ── Lectura ────────────────────────────────────────────────────────────────
// ¿La memoria tiene todos los dias entre d0 y d1?
const cubre = (d0, d1) => estado.lista && d0 >= estado.desde && d1 <= estado.hasta;

// Filtro de filas. sel = { origen: [...]|null, sucursal: [...]|null, canal: [...]|null } con
// textos; null = todos. Devuelve una funcion fila -> boolean.
function filtro(sel) {
  const set = (k, l) => l && new Set(l.map(x => idx[k].get(String(x))).filter(i => i !== undefined));
  const o = set('orig', sel.origen), s = set('suc', sel.sucursal), c = set('canal', sel.canal);
  return f => (!o || o.has(f[F.ORIG])) && (!s || s.has(f[F.SUC])) && (!c || c.has(f[F.CANAL]));
}

// Origenes cuyas unidades van sin kiosco cuando el tablero pide S/K (regla de origen, fuentes.js).
// Devuelve una funcion fila -> boolean; null = sin S/K.
function sinKiosco(activo) {
  if (!activo) return null;
  const s = new Set(KIOSCO.origenes.map(o => idx.orig.get(o)).filter(i => i !== undefined));
  return f => s.has(f[F.ORIG]);
}
// Totales de un dia que pasan el filtro: { unidades, venta, tickets }. sk (de sinKiosco): a esas
// filas se les restan las unidades de kiosco. La venta y los tickets no cambian.
function delDia(d, pasa, sk) {
  let u = 0, v = 0, t = 0;
  for (const f of dias.get(d) || []) if (pasa(f)) {
    u += f[F.U] - (sk && sk(f) ? f[F.K] || 0 : 0); v += f[F.V]; t += f[F.T];
  }
  return { unidades: u, venta: v, tickets: t };
}
// Totales de d0..d1 (inclusive). null si la memoria no cubre el rango.
function total(d0, d1, pasa, sk) {
  if (!cubre(d0, d1)) return null;
  const r = { unidades: 0, venta: 0, tickets: 0 };
  for (let d = d0; d <= d1; d = U.sumarDias(d, 1)) {
    const x = delDia(d, pasa, sk);
    r.unidades += x.unidades; r.venta += x.venta; r.tickets += x.tickets;
  }
  return r;
}

// Totales de d0..d1 por farmacia (Info farmacias, 03/12): Map id -> { unidades, venta, tickets }.
// null si la memoria no cubre el rango. Mismas reglas que total().
function porSucursal(d0, d1, pasa, sk) {
  if (!cubre(d0, d1)) return null;
  const r = new Map();
  for (let d = d0; d <= d1; d = U.sumarDias(d, 1)) {
    for (const f of dias.get(d) || []) if (pasa(f)) {
      const id = dic.suc[f[F.SUC]];
      let x = r.get(id);
      if (!x) r.set(id, x = { unidades: 0, venta: 0, tickets: 0 });
      x.unidades += f[F.U] - (sk && sk(f) ? f[F.K] || 0 : 0); x.venta += f[F.V]; x.tickets += f[F.T];
    }
  }
  return r;
}

// Valores distintos de origen, farmacia y canal con venta entre d0 y d1 (para los filtros).
function valores(d0, d1) {
  const o = new Set(), s = new Set(), c = new Set();
  for (let d = d0; d <= d1; d = U.sumarDias(d, 1)) {
    for (const f of dias.get(d) || []) { o.add(dic.orig[f[F.ORIG]]); s.add(dic.suc[f[F.SUC]]); c.add(dic.canal[f[F.CANAL]]); }
  }
  return { origen: [...o], sucursal: [...s], canal: [...c] };
}

const lista = () => estado.lista;
const resumen = () => ({ lista: estado.lista, desde: estado.desde, hasta: estado.hasta, actualizada: estado.actualizada, cargando: estado.cargando, progreso: estado.progreso, error: estado.error });

const faltaCarga = () => estado.lista && cargas.pendiente(estado.carga);

module.exports = { faltaCarga, cargarDeDisco, mantener, cubre, filtro, sinKiosco, delDia, total, porSucursal, valores, lista, resumen };
