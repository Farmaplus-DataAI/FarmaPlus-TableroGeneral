// Cargas del DW (21/12, copiado del Gerencial: su cargas.js del 10/12, sin listo() del mail del hub).
// Las memorias de totales, unidad de negocio y productos releen sus ultimos dias DESPUES de cada
// carga del DW, no cada hora: si el DW corrigio o completo un dia (ayer llega incompleto en la
// primera carga), el tablero lo toma a los pocos minutos, y nunca se relee en medio de una carga.
//
// ultima() = momento de la ultima carga terminada. Si una memoria no se releyo despues, toca releer.
//
// Se lee del log de cargas del DW (LOG_CARGAS en fuentes.js): el FIN del ultimo paso de Gold. Lo
// revisa index.js cada DW_CARGA_LOG_MIN minutos (5). Una carga postergada (SKIP) no deja FIN: no
// se relee nada, porque nada cambio. Tambien toma las cargas que se corren a mano fuera de horario.
//
// Respaldo: si el log no se pudo leer en los ultimos 30 min (permiso, DW caido) o DW_CARGA_LOG=no,
// la carga se supone por horario: hora de inicio + DW_CARGA_ESPERA.
//   DW_CARGA_LOG      si (por defecto) / no
//   DW_CARGAS         horas de inicio de las cargas (por defecto 0,6,12,18), hora del contenedor (TZ)
//   DW_CARGA_ESPERA   minutos despues del inicio para releer, solo por horario (por defecto 60)

const { getPool, sql } = require('./db');
const { LOG_CARGAS: L } = require('./fuentes');

const USAR_LOG = (process.env.DW_CARGA_LOG || 'si') !== 'no';
const VIGENCIA = 30 * 60 * 1000;
const HORAS = (process.env.DW_CARGAS || '0,6,12,18').split(',').map(Number).filter(h => h >= 0 && h < 24);
const ESPERA = (Number(process.env.DW_CARGA_ESPERA) || 60) * 60 * 1000;

const log = { fin: null, id: null, leido: 0, error: null }; // ultima carga terminada segun el log

const hora = ms => new Date(ms).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).replace(',', '');

function porHorario(ahora) {
  const d = new Date(ahora);
  d.setMinutes(0, 0, 0);
  for (let i = 0; i < 48; i++, d.setHours(d.getHours() - 1)) {
    if (HORAS.includes(d.getHours()) && d.getTime() + ESPERA <= ahora) return d.getTime() + ESPERA;
  }
  return 0;
}

// ¿Se esta usando el log? (prendido y leido bien hace menos de VIGENCIA)
const conLog = () => USAR_LOG && log.leido > 0 && Date.now() - log.leido <= VIGENCIA;

const ultima = (ahora = Date.now()) => (conLog() ? log.fin || 0 : porHorario(ahora));

// ¿Hay una carga del DW posterior a la ultima relectura (ISO o null)?
const pendiente = (leida, ahora = Date.now()) => { const u = ultima(ahora); return u > 0 && (leida ? new Date(leida).getTime() : 0) < u; };

// Mira el log. Devuelve true si aparecio una carga terminada que no se habia visto.
async function revisar() {
  if (!USAR_LOG) return false;
  const c = L.columnas;
  try {
    const pool = await getPool();
    const r = (await pool.request()
      .input('proceso', sql.VarChar(100), L.fin.proceso)
      .input('grupo', sql.VarChar(50), L.fin.grupo)
      .input('estado', sql.VarChar(20), L.fin.estado)
      .input('mensaje', sql.VarChar(500), L.fin.mensaje)
      .query(`SELECT TOP 1 ${c.id} AS id, ${c.fecha} AS fecha FROM ${L.nombre}
        WHERE ${c.proceso} = @proceso AND ${c.grupo} = @grupo AND ${c.estado} = @estado AND ${c.mensaje} LIKE @mensaje
        ORDER BY ${c.id} DESC`)).recordset[0];
    const id = r ? String(r.id) : null;
    const nueva = !!r && log.leido > 0 && id !== log.id;
    if (r && id !== log.id) console.log(`${log.leido ? 'Carga del DW terminada' : 'Log de cargas del DW: ultima carga terminada'}: ${hora(r.fecha)} (log ${id})`);
    if (log.error) console.log('Log de cargas del DW: se lee bien de nuevo');
    // mssql lee las fechas como UTC, y el log esta en UTC: getTime() es el momento real.
    Object.assign(log, { fin: r ? r.fecha.getTime() : null, id, leido: Date.now(), error: null });
    return nueva;
  } catch (e) {
    if (!log.error) console.error(`Log de cargas del DW: no se pudo leer (si sigue 30 min, se usa el horario ${HORAS.join(', ')} h): ${e.message}`);
    log.error = e.message;
    return false;
  }
}

// Para el log de las memorias: " (carga de las 21/12 06:31)".
const etiqueta = () => (conLog() && log.fin ? ` (carga de las ${hora(log.fin)})` : '');

const resumen = () => {
  const u = ultima();
  return {
    modo: conLog() ? 'log' : 'horario', ultima: u ? new Date(u).toISOString() : null,
    logId: log.id, logLeido: log.leido ? new Date(log.leido).toISOString() : null, logError: log.error,
    horas: HORAS, esperaMin: ESPERA / 60000
  };
};

module.exports = { ultima, pendiente, revisar, etiqueta, resumen, HORAS, USAR_LOG };
