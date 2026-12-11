const sql = require('mssql');

const config = {
  server: process.env.DB_SERVER,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  options: { encrypt: true, trustServerCertificate: true },
  connectionTimeout: 30000,
  // Limite por consulta. Los scripts de medicion lo suben con DB_TIMEOUT_MS.
  requestTimeout: Number(process.env.DB_TIMEOUT_MS) || 60000,
  pool: { max: 10, min: 0, idleTimeoutMillis: 30000 }
};

let poolPromise = null;

// Si la conexion falla (DW caido o en mantenimiento), se olvida el intento y la
// proxima consulta vuelve a probar. Antes quedaba guardada la falla y habia que
// reiniciar la API.
function getPool() {
  if (!poolPromise) {
    const pool = new sql.ConnectionPool(config);
    pool.on('error', e => { console.error('Conexion al DW:', e.message); poolPromise = null; });
    poolPromise = pool.connect().catch(e => { poolPromise = null; throw e; });
  }
  return poolPromise;
}

// Pool aparte con limite largo (10/12), para consultas lentas que corren de fondo (la equivalencia de
// clases agrupadas tarda ~75 s en el maestro Prep). Las del tablero siguen con el limite comun.
let largoPromise = null;
function getPoolLargo() {
  if (!largoPromise) {
    const pool = new sql.ConnectionPool({ ...config, requestTimeout: 300000, pool: { max: 2, min: 0, idleTimeoutMillis: 30000 } });
    pool.on('error', e => { console.error('Conexion al DW (pool largo):', e.message); largoPromise = null; });
    largoPromise = pool.connect().catch(e => { largoPromise = null; throw e; });
  }
  return largoPromise;
}

module.exports = { getPool, getPoolLargo, sql };
