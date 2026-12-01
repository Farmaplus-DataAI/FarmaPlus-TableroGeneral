require('dotenv').config();
const { getPool } = require('./db');

// Exploracion 2 del DW para el Tablero General (30/11/2026). SOLO LECTURA.
// IMPORTANTE: DW.TH_Recetas tiene datos personales de pacientes (nombre, numero de afiliado):
// este script NUNCA hace SELECT * ni lee esas columnas; solo cuenta y suma.
//   A. como arman las recetas las vistas que usaba el Power BI (comercial.VW_TH_Recetas y _2)
//   B. DW.TH_Recetas en octubre 2026: lineas, recetas, unidades, importes, origenes, estados
//   C. maestro de productos: cuantos productos no tienen descripcion o laboratorio
//   D. maestro de farmacias: valores de cluster y de Visible
//   Uso en el servidor:  docker compose exec tablero-general node src/explorar-2.js
// Se borra cuando terminemos el relevamiento.

const titulo = t => console.log('\n' + '='.repeat(80) + '\n' + t + '\n' + '='.repeat(80));
async function paso(nombre, fn) {
  try { await fn(); } catch (e) { console.log(`  ERROR en ${nombre}: ${e.message}`); }
}

async function main() {
  const pool = await getPool();
  const q = sql => pool.request().query(sql).then(r => r.recordset);
  console.log('Conectado a', process.env.DB_NAME);

  titulo('A. Vistas de recetas que usaba el Power BI');
  for (const v of ['comercial.VW_TH_Recetas', 'comercial.VW_TH_Recetas_2']) {
    await paso(v, async () => {
      const [e, n] = v.split('.');
      const c = await q(`SELECT COLUMN_NAME AS c, DATA_TYPE AS t FROM INFORMATION_SCHEMA.COLUMNS
                         WHERE TABLE_SCHEMA = '${e}' AND TABLE_NAME = '${n}' ORDER BY ORDINAL_POSITION`);
      console.log(`\n${v}\n  Columnas: ` + c.map(x => `${x.c} (${x.t})`).join(', '));
      const d = await q(`SELECT OBJECT_DEFINITION(OBJECT_ID('${v}')) AS sql`);
      console.log('  Definicion:\n' + (d[0].sql || '  (sin permiso para ver la definicion)'));
    });
  }

  titulo('B. DW.TH_Recetas, octubre 2026 (por FechaDispensacion)');
  const OCT = `FechaDispensacion >= '2026-10-01' AND FechaDispensacion < '2026-11-01'`;
  await paso('rango de fechas', async () => {
    const r = await q(`SELECT CONVERT(varchar(10), MIN(FechaDispensacion), 23) AS desde,
                              CONVERT(varchar(10), MAX(FechaDispensacion), 23) AS hasta,
                              SUM(CASE WHEN FechaDispensacion IS NULL THEN 1 ELSE 0 END) AS sinFecha
                       FROM DW.TH_Recetas`);
    console.log('  Toda la tabla:', r[0]);
  });
  await paso('totales', async () => {
    const r = await q(`SELECT COUNT(*) AS lineas,
                              COUNT(DISTINCT IDReceta) AS recetasPorId,
                              COUNT(DISTINCT CONCAT(Origen, '|', Sucursal, '|', IDReceta)) AS recetasPorOrigenSucursal,
                              SUM(Cantidad) AS unidades,
                              SUM(Cantidad * Precio) AS cantidadPorPrecio,
                              SUM(CobImporte) AS cobertura
                       FROM DW.TH_Recetas WHERE ${OCT}`);
    console.log('  Totales:', r[0]);
  });
  await paso('por origen', async () => {
    console.table(await q(`SELECT Origen, COUNT(*) AS lineas, COUNT(DISTINCT Sucursal) AS sucursales
                           FROM DW.TH_Recetas WHERE ${OCT} GROUP BY Origen ORDER BY Origen`));
  });
  await paso('tipo y estado', async () => {
    console.table(await q(`SELECT Tipo, estado, Presentada, Pendiente, COUNT(*) AS lineas
                           FROM DW.TH_Recetas WHERE ${OCT}
                           GROUP BY Tipo, estado, Presentada, Pendiente ORDER BY lineas DESC`));
  });
  await paso('TotReceta por receta', async () => {
    // Si TotReceta se repite igual en todas las lineas de una receta, es un total de cabecera.
    const r = await q(`SELECT COUNT(*) AS recetasConVariasLineas,
                              SUM(CASE WHEN minTot = maxTot THEN 1 ELSE 0 END) AS conMismoTotReceta
                       FROM (SELECT Origen, Sucursal, IDReceta, MIN(TotReceta) AS minTot, MAX(TotReceta) AS maxTot
                             FROM DW.TH_Recetas WHERE ${OCT}
                             GROUP BY Origen, Sucursal, IDReceta HAVING COUNT(*) > 1) x`);
    console.log('  ', r[0]);
  });

  titulo('C. Maestro de productos: descripcion y laboratorio');
  await paso('maestro', async () => {
    const r = await q(`SELECT COUNT(*) AS productos,
                              SUM(CASE WHEN LTRIM(RTRIM(ISNULL(DESCRIPCION, ''))) = '' THEN 1 ELSE 0 END) AS sinDescripcion,
                              SUM(CASE WHEN LTRIM(RTRIM(ISNULL(Laboratorio, ''))) = '' THEN 1 ELSE 0 END) AS sinLaboratorio,
                              COUNT(DISTINCT Laboratorio) AS laboratorios
                       FROM DW.VW_TR_MaestroProductos_Prep`);
    console.log('  ', r[0]);
    console.table(await q(`SELECT Unidad_de_Negocio,
                                  SUM(CASE WHEN LTRIM(RTRIM(ISNULL(DESCRIPCION, ''))) = '' THEN 1 ELSE 0 END) AS sinDescripcion,
                                  COUNT(*) AS productos
                           FROM DW.VW_TR_MaestroProductos_Prep GROUP BY Unidad_de_Negocio ORDER BY 1`));
  });

  titulo('D. Maestro de farmacias: cluster y Visible');
  await paso('farmacias', async () => {
    console.table(await q(`SELECT ISNULL(cluster, '(vacio)') AS cluster, Visible, COUNT(*) AS farmacias
                           FROM comercial.VW_Dim_Farmacia GROUP BY cluster, Visible ORDER BY 1, 2`));
  });

  await pool.close();
  console.log('\nListo.');
  process.exit(0);
}
main().catch(e => { console.error('FALLO:', e.message); process.exit(1); });
