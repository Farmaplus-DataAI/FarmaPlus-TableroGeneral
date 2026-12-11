// Cruce del archivo de objetivos (dev/convertir-objetivos.py) con el DW (10/12/2026), antes de
// conectar Cumplimiento:
//   1) que tiene el archivo (meses, farmacias, pares unidad de negocio / clase);
//   2) farmacias: las del archivo contra el maestro de farmacias (comercial.VW_Dim_Farmacia) y,
//      mes a mes, contra las que vendieron (memoria de totales, copia en disco);
//   3) clases: las del archivo contra las del maestro de productos (las mismas de Categorias), por
//      nombre sin tildes ni mayusculas;
//   4) (10/12) clases agrupadas del maestro Prep (ID_UN_Agrupada, ID_Clase_Agrupada) contra los IDs del
//      archivo, y si cada unidad|clase del maestro cae en una sola agrupada.
//   Solo el paso 4:  ... node diag/cruce-objetivos.js ids
// SOLO LECTURA. Imprime codigos, nombres y conteos, NINGUN importe.
//   Uso en el servidor (el archivo copiado antes a /app/datos/objetivos.json.gz):
//     docker compose exec tablero-general node diag/cruce-objetivos.js
//   Otro archivo: OBJETIVOS_ARCHIVO=/ruta/objetivos.json.gz
process.env.DB_TIMEOUT_MS = process.env.DB_TIMEOUT_MS_DIAG || '900000';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { getPool } = require('../src/db');
const { MAESTRO, MAESTROS, ZONAL, EXCLUIDAS } = require('../src/fuentes');

const ARCHIVO = process.env.OBJETIVOS_ARCHIVO || path.join(__dirname, '..', 'datos', 'objetivos.json.gz');
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
const orden = (a, b) => (a.length - b.length) || (a < b ? -1 : a > b ? 1 : 0);
const lista = xs => [...xs].sort(orden).join(', ') || '(ninguna)';

async function main() {
  if (!fs.existsSync(ARCHIVO)) throw new Error(`No esta el archivo ${ARCHIVO}: copiarlo antes (ver el encabezado).`);
  const obj = JSON.parse(zlib.gunzipSync(fs.readFileSync(ARCHIVO)).toString('utf8'));
  const farmsArchivo = new Set(obj.filas.map(f => f[1]));
  const meses = [...new Set(obj.filas.map(f => f[0].slice(0, 7)))].sort();
  console.log(`1) Archivo: ${obj.archivo} (generado ${obj.generado}), formato ${obj.formato}`);
  console.log(`   ${obj.filas.length.toLocaleString('es-AR')} filas, ${obj.desde} a ${obj.hasta}, ${farmsArchivo.size} farmacias, ${obj.clases.length} pares unidad/clase`);

  const pool = await getPool();
  if (process.argv[2] === 'ids') { await idsDelMaestro(pool, obj); process.exit(0); }
  // 2) Farmacias.
  const z = ZONAL.columnas;
  const dim = (await pool.request().query(`SELECT CAST(${z.sucursal} AS nvarchar(100)) AS id, ${z.responsable} AS zonal FROM ${ZONAL.nombre}`)).recordset;
  const enDim = new Map(dim.map(r => [String(r.id).trim(), r.zonal]));
  console.log(`\n2) Farmacias. Maestro de farmacias: ${enDim.size}.`);
  console.log(`   En el archivo y NO en el maestro: ${lista([...farmsArchivo].filter(f => !enDim.has(f)))}`);
  console.log(`   Excluidas por el tablero (administrativas) que tienen meta: ${lista([...farmsArchivo].filter(f => EXCLUIDAS.includes(f)))}`);

  const memoria = require('../src/memoria');
  memoria.cargarDeDisco();
  const r = memoria.resumen();
  if (!r.lista) console.log('   (sin copia de la memoria de totales: no se compara contra la venta)');
  else {
    console.log(`   Mes a mes contra las farmacias con venta (memoria ${r.desde} a ${r.hasta}):`);
    for (const m of meses.filter(m => m >= '2025-01' && m + '-01' <= r.hasta)) {
      const d0 = m + '-01', fin = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);
      const venta = new Set(memoria.valores(d0, fin < r.hasta ? fin : r.hasta).sucursal);
      const meta = new Set(obj.filas.filter(f => f[0].startsWith(m)).map(f => f[1]));
      const metaSinVenta = [...meta].filter(f => !venta.has(f)), ventaSinMeta = [...venta].filter(f => !meta.has(f));
      console.log(`   ${m}: con meta ${meta.size}, con venta ${venta.size}, en las dos ${[...meta].filter(f => venta.has(f)).length}`);
      if (metaSinVenta.length) console.log(`      con meta y sin venta: ${lista(metaSinVenta)}`);
      if (ventaSinMeta.length) console.log(`      con venta y sin meta: ${lista(ventaSinMeta)}`);
    }
  }

  // 3) Clases.
  const mc = MAESTRO.columnas;
  const ms = (await pool.request().query(`
    SELECT ${mc.udn} AS udn, ${mc.clase} AS clase, COUNT(*) AS n FROM ${MAESTRO.nombre}
    GROUP BY ${mc.udn}, ${mc.clase}`)).recordset;
  const udns = new Map(), clases = new Map();
  for (const x of ms) {
    udns.set(norm(x.udn), x.udn);
    clases.set(norm(x.clase), (clases.get(norm(x.clase)) || []).concat(`${x.udn} › ${x.clase}`));
  }
  const usoMeses = new Map();
  for (const f of obj.filas) if (f[2] >= 0) { const s = usoMeses.get(f[2]) || new Set(); s.add(f[0].slice(0, 7)); usoMeses.set(f[2], s); }
  console.log(`\n3) Clases. Maestro (${MAESTRO.nombre}): ${udns.size} unidades de negocio, ${clases.size} clases.`);
  console.log('   Unidades del maestro: ' + [...udns.values()].map(String).sort().join(' · '));
  const usadas = new Set();
  obj.clases.forEach(([idUn, un, idCl, cl], i) => {
    const m = [...(usoMeses.get(i) || [])].sort();
    const parUn = udns.get(norm(un)), parCl = clases.get(norm(cl));
    if (parCl) usadas.add(norm(cl));
    console.log(`   ${idUn || '-'} ${un || '-'} › ${idCl || '-'} ${cl || '-'}  [${m.length ? `${m[0]} a ${m[m.length - 1]}` : 'sin filas'}]`
      + `\n      unidad: ${parUn ? 'OK' : 'SIN PAREJA'} · clase: ${parCl ? 'OK (' + parCl.join(' | ') + ')' : 'SIN PAREJA'}`);
  });
  const sinMeta = [...clases.keys()].filter(k => !usadas.has(k)).map(k => clases.get(k).join(' | '));
  console.log(`   Clases del maestro sin meta en el archivo (${sinMeta.length}): ${sinMeta.sort().join(' · ') || '(ninguna)'}`);
  await idsDelMaestro(pool, obj);
  process.exit(0);
}

// 4) Columnas de cada maestro de productos y valores de las que tienen codigos J (J0101, J111, J2111...).
// (10/12) Se trababa: cada consulta avisa antes de empezar, no espera bloqueos del DW (lectura sin
// bloqueo, LOCK_TIMEOUT) y si tarda mas de TOPE se saltea y sigue con la siguiente.
const TOPE = Number(process.env.DIAG_TOPE_MS) || 120000;
const SIN_BLOQUEO = 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED; SET LOCK_TIMEOUT 15000;';
async function consultar(pool, texto, sqlTexto, entradas = {}) {
  process.stdout.write(`   … ${texto}`);
  const t = Date.now(), req = pool.request();
  for (const [k, v] of Object.entries(entradas)) req.input(k, v);
  let corte;
  try {
    const r = await Promise.race([req.query(SIN_BLOQUEO + sqlTexto),
      new Promise((_, mal) => { corte = setTimeout(() => mal(new Error(`más de ${TOPE / 1000} s, se saltea`)), TOPE); })]);
    console.log(` (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    return r.recordset;
  } catch (e) {
    console.log(` → no se pudo: ${e.message}`);
    return null;
  } finally { clearTimeout(corte); }
}

async function idsDelMaestro(pool, obj) {
  // (10/12) El paso anterior encontro las columnas agrupadas en el maestro Prep (gold ya agrupa):
  // ID_UN_Agrupada, UN_Agrupada, ID_Clase_Agrupada, Clase_Agrupada. Una sola consulta: cada
  // unidad/clase del maestro con su agrupada, para ver si los IDs del Excel cruzan y si la
  // equivalencia unidad|clase -> agrupada es unica (la memoria de categorias guarda unidad|clase).
  const m = MAESTROS.mdp;
  console.log(`\n4) Clases agrupadas del maestro (${m.nombre}):`);
  const filas = await consultar(pool, 'agrupadas', `
    SELECT ID_UN_Agrupada AS idUn, UN_Agrupada AS un, ID_Clase_Agrupada AS idCl, Clase_Agrupada AS cl,
           ${m.columnas.udn} AS udn, ${m.columnas.clase} AS clase, COUNT(*) AS n
    FROM ${m.nombre}
    GROUP BY ID_UN_Agrupada, UN_Agrupada, ID_Clase_Agrupada, Clase_Agrupada, ${m.columnas.udn}, ${m.columnas.clase}`);
  if (!filas) return;
  const t = v => String(v ?? '').trim();
  const agr = new Map();
  for (const r of filas) {
    const k = `${t(r.idUn)}|${t(r.idCl)}`;
    if (!agr.has(k)) agr.set(k, { idUn: t(r.idUn), un: t(r.un), idCl: t(r.idCl), cl: t(r.cl), n: 0, de: [] });
    const a = agr.get(k); a.n += r.n; a.de.push(`${t(r.udn)} › ${t(r.clase)} (${r.n})`);
  }
  const lista = [...agr.values()].sort((a, b) => (a.idUn + a.idCl).localeCompare(b.idUn + b.idCl));
  console.log(`   ${lista.length} clases agrupadas:`);
  for (const a of lista) {
    console.log(`   ${(a.idUn || '(vacio)').padEnd(5)} ${a.un} › ${(a.idCl || '(vacio)').padEnd(6)} ${a.cl} · ${a.n} productos`);
    console.log(`         de: ${a.de.slice(0, 15).join(' · ')}${a.de.length > 15 ? ` · ... y ${a.de.length - 15} mas` : ''}`);
  }
  // Excel contra maestro, por ID.
  const idsUn = new Set(lista.map(a => a.idUn)), idsCl = new Set(lista.map(a => a.idCl));
  console.log('\n   Pares del archivo contra el maestro (por ID):');
  for (const [idUn, un, idCl, cl] of obj.clases) {
    const okUn = idsUn.has(t(idUn)), okCl = !t(idCl) || t(idCl) === '-' ? null : idsCl.has(t(idCl));
    const par = agr.has(`${t(idUn)}|${t(idCl)}`);
    console.log(`   ${t(idUn)} ${un} › ${t(idCl) || '-'} ${cl || ''}: unidad ${okUn ? 'OK' : 'NO'} · clase ${okCl === null ? '(sin clase)' : okCl ? 'OK' : 'NO'}${okCl && !par ? ' (pero en otra unidad)' : ''}`);
  }
  const usadas = new Set(obj.clases.map(([, , idCl]) => t(idCl)));
  const sinMeta = lista.filter(a => !usadas.has(a.idCl)).map(a => `${a.idCl || '(vacio)'} ${a.cl}`);
  console.log(`   Agrupadas del maestro sin meta en el archivo (${sinMeta.length}): ${sinMeta.join(' · ') || '(ninguna)'}`);
  // ¿unidad|clase del maestro -> una sola agrupada?
  const porNombre = new Map();
  for (const r of filas) { const k = `${t(r.udn)}|${t(r.clase)}`; (porNombre.get(k) || porNombre.set(k, new Set()).get(k)).add(t(r.idCl)); }
  const ambiguas = [...porNombre].filter(([, v]) => v.size > 1);
  console.log(`\n   unidad|clase del maestro que caen en mas de una agrupada: ${ambiguas.length}`);
  for (const [k, v] of ambiguas.slice(0, 40)) console.log(`      ${k.replace('|', ' › ')} → ${[...v].join(', ')}`);
}

main().catch(e => { console.error('FALLO:', e.message); process.exit(1); });
