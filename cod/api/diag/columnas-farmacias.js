require('dotenv').config();
const { getPool } = require('../src/db');
const { ZONAL } = require('../src/fuentes');

// Columnas del maestro de farmacias (comercial.VW_Dim_Farmacia) para Info farmacias (03/12/2026).
// SOLO LECTURA: INFORMATION_SCHEMA y, por columna, cuantos valores distintos tiene y (si son pocos)
// cuales y cuantas farmacias tiene cada uno. No toca la venta.
//   Uso en el servidor:  docker compose exec tablero-general node diag/columnas-farmacias.js
const POCOS = 12;

async function main() {
  const pool = await getPool();
  const [esquema, nombre] = ZONAL.nombre.split('.');
  const cols = (await pool.request().input('e', esquema).input('n', nombre).query(`
    SELECT COLUMN_NAME AS col, DATA_TYPE AS tipo FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = @e AND TABLE_NAME = @n ORDER BY ORDINAL_POSITION`)).recordset;
  const total = (await pool.request().query(`SELECT COUNT(*) AS n FROM ${ZONAL.nombre}`)).recordset[0].n;
  console.log(`${ZONAL.nombre}: ${total} filas, ${cols.length} columnas\n`);
  for (const { col, tipo } of cols) {
    const q = `[${col.replace(/]/g, ']]')}]`;
    const n = (await pool.request().query(`SELECT COUNT(DISTINCT ${q}) AS n, SUM(CASE WHEN ${q} IS NULL THEN 1 ELSE 0 END) AS nulos FROM ${ZONAL.nombre}`)).recordset[0];
    let detalle = '';
    if (n.n <= POCOS) {
      const v = (await pool.request().query(`SELECT ${q} AS v, COUNT(*) AS c FROM ${ZONAL.nombre} GROUP BY ${q} ORDER BY COUNT(*) DESC`)).recordset;
      detalle = ' → ' + v.map(x => `${x.v === null ? 'NULL' : JSON.stringify(String(x.v).trim())} (${x.c})`).join(', ');
    }
    console.log(`  ${col} [${tipo}]: ${n.n} distintos, ${n.nulos} nulos${detalle}`);
  }
  await pool.close();
}
main().then(() => process.exit(0)).catch(e => { console.error('FALLO:', e.message); process.exit(1); });
