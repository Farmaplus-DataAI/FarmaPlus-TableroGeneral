// Cuanto tarda un mes de la memoria de totales segun como se separan las unidades de kiosco
// (10/12/2026), para decidir si conviene leer la lista de kiosco una sola vez:
//   A) como hoy: cada mes cruza las ventas con el maestro (SELECT DISTINCT de los productos de kiosco)
//   B) la lista de kiosco leida una vez y pasada al mes como tabla de numeros (VALUES)
//   C) sin kiosco (solo para ver cuanto cuesta el cruce; NO sirve para la memoria)
// Despues compara A y B fila por fila (fecha x farmacia x origen x canal): tienen que dar igual.
// SOLO LECTURA y solo venta (no toca DW.TH_Recetas). Imprime tiempos y conteos, ningun importe.
//   Uso en el servidor:  docker compose exec tablero-general node diag/velocidad-memoria.js [AAAA-MM]
//   Sin mes: el ultimo mes cerrado. Tarda unos minutos (corre el mes 4 veces).
process.env.DB_TIMEOUT_MS = process.env.DB_TIMEOUT_MS_DIAG || '900000'; // 15 min por consulta
require('dotenv').config();
const { getPool, sql } = require('../src/db');
const { MAESTRO, KIOSCO, base } = require('../src/fuentes');

const seg = t => ((Date.now() - t) / 1000).toFixed(1) + ' s';
const mil = n => Number(n).toLocaleString('es-AR');
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, '');

// La misma consulta que memoria.js (leerRango), con el cruce de kiosco que se le pase.
function consulta(cruce, conKiosco = true) {
  return `
      SELECT CONVERT(varchar(10), b.Fecha, 23) AS fecha, b.Sucursal AS sucursal, b.Origen AS origen,
             ISNULL(b.Canal, '') AS canal,
             SUM(b.Unidades) AS u, SUM(b.Venta) AS v,
             COUNT(DISTINCT CASE WHEN ISNULL(b.Tipo, '') <> 'NC' THEN b.Ticket END) AS t,
             ${conKiosco ? 'SUM(CASE WHEN k.producto IS NOT NULL THEN b.Unidades ELSE 0 END)' : '0'} AS k
      FROM (
        ${base([['m0', 'm1']], [['producto', 'Producto', 'bigint']])}
      ) b
      ${cruce}
      GROUP BY b.Fecha, b.Sucursal, b.Origen, ISNULL(b.Canal, '')
      OPTION (RECOMPILE)`;
}

// Lista de numeros como tabla, de a 1000 por VALUES (limite del constructor de filas).
function tablaDeNumeros(ids) {
  if (!ids.length) return '(SELECT CAST(NULL AS bigint) AS producto WHERE 1 = 0)';
  const partes = [];
  for (let i = 0; i < ids.length; i += 1000) partes.push(`SELECT producto FROM (VALUES ${ids.slice(i, i + 1000).map(x => `(${x})`).join(',')}) v(producto)`);
  return `(${partes.join(' UNION ALL ')})`;
}

async function main() {
  const arg = process.argv[2];
  const hoy = new Date();
  const ini = /^\d{4}-\d{2}$/.test(arg || '') ? new Date(arg + '-01T00:00:00Z') : new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth() - 1, 1));
  const fin = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 1));
  console.log(`Mes medido: ${ini.toISOString().slice(0, 7)}\n`);
  const pool = await getPool();
  const mc = MAESTRO.columnas;
  const correr = async q => (await pool.request()
    .input('m0', sql.VarChar(8), ymd(ini)).input('m1', sql.VarChar(8), ymd(fin))
    .input('kiosco', sql.NVarChar(100), KIOSCO.udn)
    .query(q)).recordset;

  // 1) Lista de kiosco, una sola vez.
  let t = Date.now();
  const ids = (await pool.request().input('kiosco', sql.NVarChar(100), KIOSCO.udn).query(`
    SELECT DISTINCT CAST(${mc.producto} AS bigint) AS producto FROM ${MAESTRO.nombre}
    WHERE ${mc.udn} = @kiosco AND ${mc.producto} IS NOT NULL`)).recordset
    .map(r => String(r.producto)).filter(x => /^-?\d+$/.test(x));
  console.log(`1) Lista de kiosco (${KIOSCO.udn}): ${mil(ids.length)} productos · ${seg(t)}`);

  const A = `LEFT JOIN (SELECT DISTINCT CAST(${mc.producto} AS bigint) AS producto FROM ${MAESTRO.nombre}
                 WHERE ${mc.udn} = @kiosco) k ON k.producto = b.Producto`;
  const B = `LEFT JOIN ${tablaDeNumeros(ids)} k ON k.producto = b.Producto`;
  const tiempos = {};
  const medir = async (nombre, q) => { const t0 = Date.now(); const r = await correr(q); tiempos[nombre] = (tiempos[nombre] || []).concat((Date.now() - t0) / 1000); console.log(`   ${nombre}: ${mil(r.length)} filas · ${seg(t0)}`); return r; };

  // 2) Las tres formas. A se corre dos veces (la primera puede pagar el cache del DW).
  console.log('\n2) Un mes de la memoria:');
  await medir('A como hoy (1ra vez)', consulta(A));
  const rA = await medir('A como hoy', consulta(A));
  const rB = await medir('B lista leida una vez', consulta(B));
  await medir('C sin kiosco (referencia)', consulta('', false));

  // 3) A y B tienen que dar exactamente lo mismo.
  const clave = f => [f.fecha, f.sucursal, f.origen, f.canal].join('|');
  const r2 = x => Math.round((Number(x) || 0) * 100);
  const mapa = new Map(rA.map(f => [clave(f), f]));
  let distintas = 0, faltan = 0;
  for (const f of rB) {
    const a = mapa.get(clave(f));
    if (!a) { faltan++; continue; }
    if (['u', 'v', 't', 'k'].some(k => r2(a[k]) !== r2(f[k]))) distintas++;
    mapa.delete(clave(f));
  }
  faltan += mapa.size;
  console.log(`\n3) Comparacion A contra B: ${mil(rB.length)} filas, ${distintas} con valores distintos, ${faltan} que estan en una sola.`);
  console.log(distintas || faltan ? '   NO coinciden: no aplicar el cambio.' : '   Coinciden exacto.');

  // 4) Estimacion para la carga completa (desde 2023-01 hasta el mes medido).
  const meses = (ini.getUTCFullYear() - 2023) * 12 + ini.getUTCMonth() + 1;
  const est = s => `${(s * meses / 60).toFixed(1)} min`;
  const a = tiempos['A como hoy'][0], b = tiempos['B lista leida una vez'][0];
  console.log(`\n4) Carga completa (${meses} meses): como hoy ~${est(a)} · con la lista ~${est(b)} · refresco de la noche (13 meses): ${(a * 13 / 60).toFixed(1)} min -> ${(b * 13 / 60).toFixed(1)} min`);
  process.exit(0);
}

main().catch(e => { console.error('FALLO:', e.message); process.exit(1); });
