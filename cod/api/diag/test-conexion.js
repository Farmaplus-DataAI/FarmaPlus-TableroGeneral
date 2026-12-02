require('dotenv').config();
const { getPool } = require('../src/db');
const { FUENTES, DIMENSION, ZONAL, MAESTRO } = require('../src/fuentes');

// Verifica la conexion al DW y que existan las tablas y columnas de fuentes.js que ya estan
// validadas en el Gerencial. SOLO LECTURA: INFORMATION_SCHEMA y la fecha maxima de la venta.
// No trae filas de venta (no imprime numeros).
//   Uso en el servidor:  docker compose exec tablero-general npm run test-conexion
//   (02/12: movido de src/ a diag/, con los diagnosticos de solo lectura)
async function main() {
  console.log('Conectando a', process.env.DB_SERVER + ':' + process.env.DB_PORT, '->', process.env.DB_NAME);
  let problemas = 0;
  try {
    const pool = await getPool();
    console.log('OK, conectado.\n');

    const objetos = [...FUENTES, DIMENSION, ZONAL, MAESTRO];
    for (const v of objetos) {
      const [esquema, nombre] = v.nombre.replace(/[[\]]/g, '').split('.');
      const cols = await pool.request()
        .input('esquema', esquema).input('nombre', nombre)
        .query(`SELECT COLUMN_NAME AS columna FROM INFORMATION_SCHEMA.COLUMNS
                WHERE TABLE_SCHEMA = @esquema AND TABLE_NAME = @nombre`);
      if (!cols.recordset.length) {
        console.log(`  ${v.nombre}: NO EXISTE o el usuario no tiene permiso`);
        problemas++;
        continue;
      }
      const hay = new Set(cols.recordset.map(c => c.columna.toLowerCase()));
      const faltan = Object.values(v.columnas).filter(c => c && /^\w+$/.test(c) && !hay.has(c.toLowerCase()));
      console.log(`  ${v.nombre}: ${cols.recordset.length} columnas${faltan.length ? ' · FALTAN: ' + faltan.join(', ') : ' · OK'}`);
      problemas += faltan.length;
    }

    // Ultimo dia con venta de cada tabla (solo la fecha, sin importes).
    console.log('\nUltimo dia cargado:');
    for (const f of FUENTES) {
      try {
        const r = await pool.request().query(
          `SELECT CONVERT(varchar(10), MAX(Fecha), 23) AS hasta FROM ${f.nombre} WHERE Fecha >= DATEADD(MONTH, -2, GETDATE())`);
        console.log(`  ${f.nombre}: ${r.recordset[0].hasta || '(sin datos en los ultimos 2 meses)'}`);
      } catch (e) { console.log(`  ${f.nombre}: no se pudo leer (${e.message})`); problemas++; }
    }

    console.log(problemas ? `\nHay ${problemas} problema(s).` : '\nTodo OK.');
    await pool.close();
    process.exit(problemas ? 1 : 0);
  } catch (e) {
    console.error('FALLO:', e.message);
    process.exit(1);
  }
}
main();
