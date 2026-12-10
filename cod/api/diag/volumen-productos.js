// Cuanto pesaria y cuanto tardaria traer la venta por producto (10/12/2026), para decidir como
// conectar Productos, Buscador y Laboratorio:
//   A) memoria mes × farmacia × producto (como la de unidad de negocio, un nivel mas abajo)
//   B) consulta al DW por pedido (un producto, por tienda, mes y mismo mes del año anterior)
//   (10/12) tambien cuenta los renglones POR DIA del mismo mes.
// SOLO LECTURA y solo venta (no toca DW.TH_Recetas). Imprime conteos y tiempos, ningun importe.
//   Uso en el servidor:  docker compose exec tablero-general node diag/volumen-productos.js [AAAA-MM]
//   Sin mes: el ultimo mes cerrado. Puede tardar varios minutos (lee un mes entero por producto).
process.env.DB_TIMEOUT_MS = process.env.DB_TIMEOUT_MS_DIAG || '900000'; // 15 min por consulta
require('dotenv').config();
const { getPool, sql } = require('../src/db');
const { FUENTES, MAESTRO, MAESTRO_EXTRA, base, fuera } = require('../src/fuentes');

const BYTES = 20;    // por renglon en memoria: farmacia 2 + origen 1 + canal 1 + mes 1 + producto 4 + unidades 4 + venta 8 (redondeado)
const MESES = 24;    // los que necesitaria Laboratorio (12 + su año anterior)
const seg = t => ((Date.now() - t) / 1000).toFixed(1) + ' s';
const mil = n => Number(n).toLocaleString('es-AR');
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, '');

async function main() {
  const arg = process.argv[2];
  const hoy = new Date();
  const ini = /^\d{4}-\d{2}$/.test(arg || '') ? new Date(arg + '-01T00:00:00Z') : new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth() - 1, 1));
  const fin = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 1));
  const iniAA = new Date(Date.UTC(ini.getUTCFullYear() - 1, ini.getUTCMonth(), 1));
  const finAA = new Date(Date.UTC(ini.getUTCFullYear() - 1, ini.getUTCMonth() + 1, 1));
  const mes = ini.toISOString().slice(0, 7);
  console.log(`Mes medido: ${mes}\n`);
  const pool = await getPool();

  // 1) Maestro de productos con descripcion y laboratorio (se leeria una vez por dia).
  let t = Date.now();
  const m = MAESTRO.columnas;
  const ms = (await pool.request().query(`
    SELECT CAST(${m.producto} AS bigint) AS id, MAX(${MAESTRO_EXTRA.laboratorio}) AS lab
    FROM ${MAESTRO.nombre} GROUP BY CAST(${m.producto} AS bigint)`)).recordset;
  const labDe = new Map(ms.map(x => [String(x.id), x.lab == null ? '' : String(x.lab).trim()]));
  const labs = new Set([...labDe.values()].filter(Boolean));
  console.log(`1) Maestro (${MAESTRO.nombre}): ${mil(ms.length)} productos, ${mil(labs.size)} laboratorios, ${mil([...labDe.values()].filter(x => !x).length)} sin laboratorio · ${seg(t)}`);

  // 2) Opcion A: un mes por farmacia × origen × canal × producto, leido renglon a renglon
  //    (como lo leeria la memoria: mide la consulta y la transferencia).
  t = Date.now();
  const r = await new Promise((ok, mal) => {
    const req = pool.request();
    req.stream = true;
    req.input('d0', sql.VarChar(8), ymd(ini)).input('d1', sql.VarChar(8), ymd(fin));
    req.query(`
      SELECT b.Sucursal AS suc, b.Origen AS orig, ISNULL(b.Canal, '') AS canal, b.Producto AS prod,
             SUM(b.Unidades) AS u
      FROM (${base([['d0', 'd1']], [['producto', 'Producto', 'bigint']])}) b
      GROUP BY b.Sucursal, b.Origen, ISNULL(b.Canal, ''), b.Producto
      OPTION (RECOMPILE)`);
    const x = { n: 0, prods: new Set(), labsVenta: new Set(), sinMaestro: 0, uPorProd: new Map(), primero: null };
    req.on('row', f => {
      if (!x.n) x.primero = seg(t);
      x.n++;
      const p = String(f.prod);
      x.prods.add(p);
      const l = labDe.get(p);
      if (l === undefined) x.sinMaestro++; else if (l) x.labsVenta.add(l);
      x.uPorProd.set(p, (x.uPorProd.get(p) || 0) + (Number(f.u) || 0));
    });
    req.on('error', mal);
    req.on('done', () => ok(x));
  });
  const tA = (Date.now() - t) / 1000;
  console.log(`2) Opcion A, un mes con canal: ${mil(r.n)} renglones · ${tA.toFixed(1)} s (primer renglon a los ${r.primero})`);
  console.log(`   ${mil(r.prods.size)} productos con venta, ${mil(r.labsVenta.size)} laboratorios con venta, ${mil(r.sinMaestro)} renglones de productos fuera del maestro`);

  // 3) Opcion A sin canal: solo se cuenta en el DW.
  t = Date.now();
  const sc = (await pool.request().input('d0', sql.VarChar(8), ymd(ini)).input('d1', sql.VarChar(8), ymd(fin)).query(`
    SELECT COUNT(*) AS n FROM (
      SELECT b.Sucursal, b.Origen, b.Producto
      FROM (${base([['d0', 'd1']], [['producto', 'Producto', 'bigint']])}) b
      GROUP BY b.Sucursal, b.Origen, b.Producto) x
    OPTION (RECOMPILE)`)).recordset[0].n;
  console.log(`3) Opcion A, un mes sin canal: ${mil(sc)} renglones (solo contar: ${seg(t)})`);

  // 3b) Por dia (10/12, Ignacio prefiere la memoria por dia): dia × farmacia × origen × canal × producto.
  t = Date.now();
  const pd = (await pool.request().input('d0', sql.VarChar(8), ymd(ini)).input('d1', sql.VarChar(8), ymd(fin)).query(`
    SELECT COUNT(*) AS n, COUNT(DISTINCT CAST(b.Sucursal AS nvarchar(100)) + '|' + CAST(b.Producto AS varchar(20))) AS pares FROM (
      SELECT DAY(b.Fecha) AS dia, b.Sucursal, b.Origen, ISNULL(b.Canal, '') AS canal, b.Producto
      FROM (${base([['d0', 'd1']], [['producto', 'Producto', 'bigint']])}) b
      GROUP BY DAY(b.Fecha), b.Sucursal, b.Origen, ISNULL(b.Canal, ''), b.Producto) b
    OPTION (RECOMPILE)`)).recordset[0];
  const porDia = pd.n;
  console.log(`3b) Por dia, un mes con canal: ${mil(porDia)} renglones (${(porDia / r.n).toFixed(1)} veces el mes; cada farmacia-producto vende en promedio ${(porDia / pd.pares).toFixed(1)} dias) · solo contar: ${seg(t)}`);

  // 4) Opcion B: el producto mas vendido del mes, por tienda, en el mes y el mismo mes del año
  //    anterior, con el filtro de producto dentro de cada tabla. Dos veces (la segunda, con el DW
  //    ya "tibio").
  const top = [...r.uPorProd.entries()].sort((a, b) => b[1] - a[1])[0];
  const consultaB = () => {
    const partes = FUENTES.map(f => {
      const c = f.columnas;
      return `SELECT CAST(${c.sucursal} AS nvarchar(100)) AS Sucursal, ${c.fecha} AS Fecha, ${c.unidades} AS Unidades, ${c.venta} AS Venta
        FROM ${f.nombre}
        WHERE ((${c.fecha} >= @d0 AND ${c.fecha} < @d1) OR (${c.fecha} >= @a0 AND ${c.fecha} < @a1))
          AND ${c.producto} = @p${fuera(c.sucursal)}`;
    }).join('\n      UNION ALL\n      ');
    return pool.request()
      .input('d0', sql.VarChar(8), ymd(ini)).input('d1', sql.VarChar(8), ymd(fin))
      .input('a0', sql.VarChar(8), ymd(iniAA)).input('a1', sql.VarChar(8), ymd(finAA))
      .input('p', sql.BigInt, Number(top[0]))
      .query(`SELECT b.Sucursal AS suc, CASE WHEN b.Fecha >= @d0 THEN 'act' ELSE 'aa' END AS per, SUM(b.Unidades) AS u, SUM(b.Venta) AS v
        FROM (${partes}) b GROUP BY b.Sucursal, CASE WHEN b.Fecha >= @d0 THEN 'act' ELSE 'aa' END`);
  };
  if (top) {
    for (const vez of ['primera', 'segunda']) {
      t = Date.now();
      const b = (await consultaB()).recordset;
      console.log(`4) Opcion B, un producto (el mas vendido, id ${top[0]}), ${vez} vez: ${mil(b.length)} renglones · ${seg(t)}`);
    }
  }

  // 5) Estimacion para la memoria de ${MESES} meses.
  const mb = n => mil(Math.round(n * MESES * BYTES / 1048576));
  console.log(`\nEstimacion para ${MESES} meses (si los meses se parecen a ${mes}):`);
  console.log(`   con canal: ~${mil(r.n * MESES)} renglones, ~${mb(r.n)} MB en memoria, primera carga ~${Math.round(tA * MESES / 60)} min`);
  console.log(`   sin canal: ~${mil(sc * MESES)} renglones, ~${mb(sc)} MB en memoria`);
  console.log(`   POR DIA con canal: ~${mil(porDia * MESES)} renglones, ~${mb(porDia)} MB en memoria, primera carga ~${Math.round(tA * porDia / r.n * MESES / 60)} min (estimada: el tiempo del mes × ${(porDia / r.n).toFixed(1)})`);
  console.log(`   POR DIA 13 meses + por mes el resto: ~${mil(Math.round((porDia * 13 + r.n * (MESES - 13)) * BYTES / 1048576))} MB`);
  await pool.close();
}
main().then(() => process.exit(0)).catch(e => { console.error('FALLO:', e.message); process.exit(1); });
