require('dotenv').config();
const path = require('path');
const express = require('express');
const { getPool } = require('./db');

// Tablero General FarmaPlus — ESQUELETO (30/11/2026).
// Misma base que el Tablero Gerencial: el front (public/) y la API en el mismo contenedor y
// el mismo origen. Por ahora solo esta conectado al DW lo que no depende de las consultas:
//   - /api/health   la API esta viva (no toca la base)
//   - /api/estado   indicador del encabezado: prueba la conexion al DW cada PING_MIN minutos
// Las pantallas (/api/filtros, /api/kpis, ...) se van conectando al DW de a una. Mientras
// tanto, con MOCK=1 en el .env responden con los datos inventados de dev/datos-mock.js (el
// pie del tablero dice "DATOS INVENTADOS"); sin MOCK responden 503 con un aviso.

const app = express();
// En el mismo servidor: 3000-3001 Productividad, 3005-3006 Gerencial, 3007-3008 este tablero
// (verificar con docker ps antes de levantar).
const PORT = Number(process.env.PORT) || 3007;
// ENTORNO=pre en el .env de api-pre: el tablero muestra el cartel PREPRODUCCION.
const ENTORNO = process.env.ENTORNO || 'prod';
const MOCK = process.env.MOCK === '1';
const PING_MIN = Number(process.env.PING_MIN) || 10;

// Datos inventados (solo si MOCK=1). Se cargan aparte para que la API arranque igual sin ellos.
let mock = null;
if (MOCK) {
  try { mock = require('../dev/datos-mock'); }
  catch (e) { console.error('MOCK=1 pero no se encontro dev/datos-mock.js:', e.message); }
}

// Estado que muestra el tablero: conectado / actualizando / sin_conexion.
const salud = { ok: null, fallo: null, error: null, probando: false };
const iso = t => (t ? new Date(t).toISOString() : null);

// Prueba liviana: SELECT 1 (no lee ninguna tabla). Si el DW esta recargando (1, 7, 13 y 19 h)
// puede fallar: se reintenta en la siguiente vuelta.
async function probarDW() {
  salud.probando = true;
  try {
    const pool = await getPool();
    await pool.request().query('SELECT 1 AS ok');
    if (!salud.ok || (salud.fallo && salud.fallo > salud.ok)) console.log('DW conectado');
    salud.ok = Date.now();
  } catch (e) {
    salud.fallo = Date.now();
    salud.error = e.message;
    console.error('DW sin conexion:', e.message);
  } finally {
    salud.probando = false;
  }
}

// El tablero (HTML + logo) se sirve desde api/public. index.js esta en src/, por eso el '..'.
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, hora: new Date().toISOString(), mock: MOCK });
});

app.get('/api/estado', (req, res) => {
  const estado = salud.fallo && (!salud.ok || salud.fallo > salud.ok) ? 'sin_conexion'
    : salud.ok ? 'conectado' : 'actualizando';
  res.json({
    estado,
    entorno: ENTORNO,
    datosDe: null,
    ultimoOk: iso(salud.ok),
    ultimoFallo: iso(salud.fallo),
    // El front usa mock:true para avisar en el pie que los numeros son inventados.
    mock: !!mock
  });
});

// Pantallas todavia sin consultas reales. A medida que se conecten al DW, cada ruta se
// declara arriba de esta y deja de pasar por aca.
app.use('/api', (req, res) => {
  if (mock) {
    const r = mock.responder('/api' + req.path, new URLSearchParams(req.query), { entorno: ENTORNO });
    return res.status(r.status).json(r.body);
  }
  res.status(503).json({ error: 'Esta pantalla todavía no está conectada al Data Warehouse.' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`API del Tablero General escuchando en el puerto ${PORT} (${ENTORNO}${mock ? ', pantallas con datos inventados' : ''})`);
  probarDW();
  setInterval(probarDW, PING_MIN * 60 * 1000);
});
