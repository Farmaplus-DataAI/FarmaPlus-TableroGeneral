require('dotenv').config();
const path = require('path');
const express = require('express');
const { getPool } = require('./db');
const ventas = require('./ventas');
const memoria = require('./memoria');
const cargas = require('./cargas');
const dashboard = require('./dashboard');
const recetas = require('./recetas');
const { mensual } = require('./mensual');
const { farmacias } = require('./farmacias');
const memoriaUdn = require('./memoria-udn');
const memoriaProd = require('./memoria-prod');
const { categorias } = require('./categorias');
const { benchmark } = require('./benchmark');
const { resumen } = require('./resumen');
const { productos, producto, variaciones, laboratorios } = require('./productos');
const objetivos = require('./objetivos');
const { cumplimiento } = require('./cumplimiento');

// Tablero General FarmaPlus (esqueleto 30/11/2026; Dashboard conectado 01/12/2026).
// Misma base que el Tablero Gerencial: el front (public/) y la API en el mismo contenedor y
// el mismo origen.
//   - /api/health   la API esta viva (no toca la base)
//   - /api/estado   indicador del encabezado (no toca la base)
//   - /api/filtros, /api/kpis   Dashboard, desde la memoria de totales por dia (memoria.js)
//   - /api/mensual (Mes a mes, oculto) y /api/farmacias (Info farmacias, 03/12)
//   - /api/categorias (Categorias, 07/12), desde la memoria de unidad de negocio (memoria-udn.js)
//   - /api/benchmark (Ranking de tiendas, 09/12), de las dos memorias
//   - /api/resumen (tarjeta del Data Hub, 10/12), misma forma que el Gerencial (resumen.js)
//   - /api/productos y /api/producto (Buscador, 10/12) y /api/variaciones (Productos) y /api/laboratorios (Laboratorio), 10/12, desde la
//     memoria de productos (memoria-prod.js)
//   - /api/cumplimiento (Cumplimiento, 10/12): memoria de unidad de negocio contra el archivo de
//     objetivos (objetivos.js; equivalencia de clases agrupadas una vez por dia, de fondo)
// El resto de las pantallas se van conectando al DW de a una. Mientras tanto, con MOCK=1 en el
// .env responden con los datos inventados de dev/datos-mock.js (el pie del tablero lo avisa);
// sin MOCK responden 503 con un aviso.

const app = express();
// En el mismo servidor: 3000-3001 Productividad, 3005-3006 Gerencial, 3007-3008 este tablero
// (verificar con docker ps antes de levantar).
const PORT = Number(process.env.PORT) || 3007;
// ENTORNO=pre en el .env de api-pre: el tablero muestra el cartel PREPRODUCCION.
const ENTORNO = process.env.ENTORNO || 'prod';
const MOCK = process.env.MOCK === '1';
// Cada cuantos minutos se prueba el DW y se actualiza la memoria. api-pre usa 60 para no
// duplicar la carga sobre el DW (las dos copias consultan el mismo).
const PRECALENTAR_MIN = Number(process.env.PRECALENTAR_MIN) || 20;

// Datos inventados (solo si MOCK=1). Se cargan aparte para que la API arranque igual sin ellos.
let mock = null;
if (MOCK) {
  try { mock = require('../dev/datos-mock'); }
  catch (e) { console.error('MOCK=1 pero no se encontro dev/datos-mock.js:', e.message); }
}

// Estado que muestra el tablero: conectado / actualizando / sin_conexion.
const salud = { ok: null, fallo: null, error: null, probando: false };
const iso = t => (t ? new Date(t).toISOString() : null);

// Cada PRECALENTAR_MIN minutos: ultimo dia cerrado del DW y la memoria al dia. Si el DW esta
// recargando (0, 6, 12 y 18 h, hasta ~:35) puede fallar: se sigue con lo que habia y se reintenta.
// 02/12: si la falla es pasajera (el DW corta la consulta por un bloqueo con la carga, o no contesta)
// se reintenta a los REINTENTO_MIN minutos, hasta REINTENTOS veces, sin esperar a la vuelta siguiente.
const REINTENTO_MIN = 2, REINTENTOS = 3;
const PASAJERA = /deadlock|timeout|time out|timed out|failed to connect|ETIMEOUT|ESOCKET|ECONNRESET/i;
let reintentos = 0;
async function precalentar() {
  if (salud.probando) return; // ya hay una vuelta en curso
  salud.probando = true;
  try {
    const pool = await getPool();
    await pool.request().query('SELECT 1 AS ok');
    if (!salud.ok || (salud.fallo && salud.fallo > salud.ok)) console.log('DW conectado');
    salud.ok = Date.now();
    const { cerrado } = await ventas.fechas(true);
    // Farmacias y zonales al dia en la copia en disco aunque nadie haya abierto el tablero (02/12):
    // si no, el proximo reinicio en plena recarga del DW mostraria codigos en vez de nombres.
    await Promise.all([ventas.sucursales(), ventas.zonales(), ventas.infoFarmacias()]);
    await memoria.mantener(cerrado);
    if (memoria.resumen().error) throw new Error(memoria.resumen().error);
    // Recetas despues de la venta, para no cargar al DW con las dos a la vez.
    const recetasAntes = recetas.resumen().lista;
    await recetas.mantener(cerrado);
    if (!recetasAntes && recetas.resumen().lista) controlarRecetas();
    if (recetas.resumen().error) throw new Error(recetas.resumen().error);
    // Unidad de negocio (Categorias, 07/12) al final y sin esperarla: la primera carga tarda unos
    // minutos y no tiene que frenar al resto. Tiene su propio candado y sus propios errores en el log.
    // Productos (10/12) despues de unidad de negocio, para no cargar al DW con las dos a la vez.
    // Clases agrupadas (Cumplimiento, 10/12) al final: una consulta lenta, una vez por dia.
    memoriaUdn.mantener(cerrado).then(() => memoriaProd.mantener(cerrado)).then(() => objetivos.mantener());
    reintentos = 0;
  } catch (e) {
    salud.fallo = Date.now();
    salud.error = e.message;
    console.error('DW:', e.message);
    if (PASAJERA.test(e.message) && reintentos < REINTENTOS) {
      reintentos++;
      console.log(`Se reintenta en ${REINTENTO_MIN} min (${reintentos} de ${REINTENTOS})`);
      setTimeout(precalentar, REINTENTO_MIN * 60 * 1000);
    }
  } finally {
    salud.probando = false;
  }
}

// Control (02/12): TH_Recetas.Sucursal tiene que ser el mismo codigo que ID_Farmacia de la venta.
// Avisa en el log que farmacias con recetas no aparecen en la venta de Plex.
function controlarRecetas() {
  const m = memoria.resumen();
  const venta = new Set(memoria.valores(U.sumarDias(m.hasta, -89), m.hasta).sucursal);
  const conRecetas = recetas.sucursalesConRecetas();
  const faltan = conRecetas.filter(s => !venta.has(s));
  console.log(`Recetas: ${conRecetas.length} farmacias; ${faltan.length ? 'sin venta en los ultimos 90 dias: ' + faltan.join(', ') : 'todas tienen venta (mismo codigo)'}`);
}
const { util: U } = ventas;

// Ruta que responde con fn(req.query). Errores: 503 si el DW no responde o los datos se
// estan cargando; 500 si no.
function ruta(fn) {
  return async (req, res) => {
    try {
      res.json(await fn(req.query));
    } catch (e) {
      console.error(`Error en ${req.path}:`, e.message);
      const tarda = /timeout|time out|timed out|failed to connect|ETIMEOUT|ESOCKET/i.test(e.message);
      res.status(e.status || (tarda ? 503 : 500)).json({
        error: e.paraUsuario ? e.message
          : tarda ? 'El Data Warehouse se está actualizando o no responde (se carga a las 0, 6, 12 y 18 h). Probá de nuevo en unos minutos.'
          : 'No se pudo consultar el Data Warehouse'
      });
    }
  };
}

// El tablero (HTML + logo) se sirve desde api/public. index.js esta en src/, por eso el '..'.
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, hora: new Date().toISOString(), mock: MOCK });
});

app.get('/api/estado', (req, res) => {
  const mem = memoria.resumen();
  const estado = salud.probando || mem.cargando ? 'actualizando'
    : salud.fallo && (!salud.ok || salud.fallo > salud.ok) ? 'sin_conexion'
    : salud.ok ? 'conectado' : 'actualizando';
  res.json({
    estado,
    entorno: ENTORNO,
    datosDe: mem.actualizada,
    ultimoOk: iso(salud.ok),
    ultimoFallo: iso(salud.fallo),
    memoria: mem,
    recetas: recetas.resumen(),
    memoriaUdn: memoriaUdn.resumen(),
    memoriaProd: memoriaProd.resumen(),
    cargaDW: cargas.resumen(),
    // mock: 'parcial' = el Dashboard sale del DW y el resto de las pantallas de datos
    // inventados; el pie del tablero lo avisa.
    mock: mock ? 'parcial' : false
  });
});

app.get('/api/filtros', ruta(dashboard.filtros));
app.get('/api/kpis', ruta(dashboard.kpis));
app.get('/api/mensual', ruta(mensual));
app.get('/api/farmacias', ruta(farmacias));
app.get('/api/categorias', ruta(categorias));
app.get('/api/benchmark', ruta(benchmark));
app.get('/api/resumen', resumen);
app.get('/api/productos', ruta(productos));
app.get('/api/producto', ruta(producto));
app.get('/api/variaciones', ruta(variaciones));
app.get('/api/laboratorios', ruta(laboratorios));
app.get('/api/cumplimiento', ruta(cumplimiento));

// Pantallas todavia sin consultas reales. A medida que se conecten al DW, cada ruta se
// declara arriba de esta y deja de pasar por aca.
app.use('/api', (req, res) => {
  if (mock) {
    const r = mock.responder('/api' + req.path, new URLSearchParams(req.query), { entorno: ENTORNO });
    return res.status(r.status).json(r.body);
  }
  res.status(503).json({ error: 'Esta pantalla todavía no está conectada al Data Warehouse.' });
});

ventas.cargarDeDisco();
memoria.cargarDeDisco();
recetas.cargarDeDisco();
memoriaUdn.cargarDeDisco();
memoriaProd.cargarDeDisco();
objetivos.cargarDeDisco();
// Log de cargas del DW (21/12, cargas.js): cada CARGA_LOG_MIN minutos se mira si termino una carga.
// Si la memoria todavia no la releyo, se precalienta ya en lugar de esperar la vuelta siguiente.
// Es una consulta de una fila.
const CARGA_LOG_MIN = Number(process.env.DW_CARGA_LOG_MIN) || 5;
async function vigilarCargas() {
  await cargas.revisar();
  if (!salud.probando && memoria.faltaCarga()) precalentar();
}
app.listen(PORT, '0.0.0.0', () => {
  console.log(`API del Tablero General escuchando en el puerto ${PORT} (${ENTORNO}, cada ${PRECALENTAR_MIN} min, cargas del DW ${cargas.USAR_LOG ? `por log cada ${CARGA_LOG_MIN} min` : 'por horario'}${mock ? ', pantallas sin conectar con datos inventados' : ''})`);
  // Primero el log, para que el primer precalentado ya sepa cual fue la ultima carga.
  cargas.revisar().finally(precalentar);
  setInterval(precalentar, PRECALENTAR_MIN * 60 * 1000);
  if (cargas.USAR_LOG) setInterval(vigilarCargas, CARGA_LOG_MIN * 60 * 1000);
});
