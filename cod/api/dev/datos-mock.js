/* =====================================================================
   Datos INVENTADOS del Tablero General y respuestas de la API de prueba.
   Lo usan los dos:
     - mock.js        (servidor de prueba en la PC: node cod/api/dev/mock.js)
     - armar-demo.js  (archivo de demostración que se abre con doble clic)
   Así el demo y el mock muestran siempre lo mismo. El contrato está en mock.js.

   Ningún número de este archivo sale del Power BI ni del DW (18/11: se reemplazaron los que la maqueta
   original había transcripto de una captura). Solo imitan la forma: domingos bajos, semana pareja.

   Funciona en Node y en el navegador (sin dependencias): expone responder(ruta, params, env).
   ===================================================================== */
(function (raiz) {
'use strict';

const DATOS_AL = '2026-11-16';
// [día, unidades, tickets] del 1 al 16/11/2026 — inventados
const NOV = [
  [1, 8120, 15340], [2, 52310, 29480], [3, 49870, 27650], [4, 54120, 30110],
  [5, 53780, 29870], [6, 55240, 30560], [7, 44310, 24180], [8, 8530, 15920],
  [9, 51460, 28930], [10, 47920, 27210], [11, 50330, 28440], [12, 53610, 29760],
  [13, 54880, 30320], [14, 43570, 23890], [15, 7980, 15110], [16, 52740, 29350],
];
const TICKET_PROM = 38500;
// Tarjetas de la vista por defecto: sumas de NOV, así coinciden con el evolutivo. Variaciones inventadas.
const sumaNov = i => NOV.reduce((s, x) => s + x[i], 0), ultNov = NOV[NOV.length - 1];
const METRICAS_BASE = {
  unidades: { valor: sumaNov(1),               ayer: ultNov[1],               var: { mmaaHist: -4.2, mmaa: -2.4, ma: -5.1, meta1: 1.3,  meta3: -0.6 } },
  venta:    { valor: sumaNov(2) * TICKET_PROM, ayer: ultNov[2] * TICKET_PROM, var: { mmaaHist: 31.5, mmaa: 33.8, ma: -1.9, meta1: 4.2,  meta3: 1.8 } },
  tickets:  { valor: sumaNov(2),               ayer: ultNov[2],               var: { mmaaHist: -3.6, mmaa: -1.7, ma: -4.3, meta1: null, meta3: null } },
  promedio: { valor: TICKET_PROM,              ayer: TICKET_PROM,             var: { mmaaHist: 36.4, mmaa: 36.1, ma: 2.5,  meta1: null, meta3: null } },
};

const FILTROS = {
  actualizado: DATOS_AL, ultimoDato: DATOS_AL,
  origen: ['Online (mock)', 'Plex'],
  // 24 sucursales (para ver el buscador) y una sin nombre, como pasa en el DW (se muestra «Farmacia 87»)
  sucursal: [...Array.from({ length: 24 }, (_, i) => ({ id: String(101 + i), nombre: `Sucursal ${String(i + 1).padStart(2, '0')} (mock)`, tipo: 'Farmacia' })), { id: '87', nombre: '87', tipo: 'Farmacia' }],
  canal: ['Delivery (mock)', 'Mostrador (mock)'],
  responsable: ['Responsable A (mock)', 'Responsable B (mock)'],
};
// Lo que el front pide por defecto (rango del mes en curso, origen Plex): devuelve METRICAS_BASE
const DEFECTO = { desde: '2026-11-01', hasta: DATOS_AL, origen: 'Plex', sucursal: '', canal: '', responsable: '' };

/* ── Utilidades ───────────────────────────────────────────────────── */
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rnd(seed) { let x = seed || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 10000) / 10000; }; }
const aFecha = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
const aISO = f => `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
const esISO = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(aFecha(s));
// Semana como WEEKNUM de Excel/Power BI (semana empieza domingo)
function semana(f) { const ini = new Date(f.getFullYear(), 0, 1); return Math.floor(((f - ini) / 864e5 + ini.getDay()) / 7) + 1; }

// promedio por día de semana de NOV → base para los demás días inventados
const porDow = {};
NOV.forEach(([d, u, t]) => { const w = new Date(2026, 10, d).getDay(); (porDow[w] = porDow[w] || []).push([u, t]); });
const base = w => { const xs = porDow[w]; return [xs.reduce((s, x) => s + x[0], 0) / xs.length, xs.reduce((s, x) => s + x[1], 0) / xs.length]; };

function dia(f) {
  const s = aISO(f);
  if (f.getFullYear() === 2026 && f.getMonth() === 10 && f.getDate() <= 16) {
    const [, u, t] = NOV[f.getDate() - 1];
    return { u, t, venta: t * TICKET_PROM };
  }
  const r = rnd(hash(s)), j = 0.85 + r() * 0.3, [u, t] = base(f.getDay());
  return { u: u * j, t: t * j, venta: t * j * TICKET_PROM * (0.9 + r() * 0.2) };
}

/* ── /api/kpis ────────────────────────────────────────────────────── */
function kpis(q) {
  const f = { desde: DEFECTO.desde, hasta: DEFECTO.hasta, origen: '', sucursal: '', canal: '', responsable: '' };
  for (const k of Object.keys(f)) if (q.has(k)) f[k] = q.get(k);
  if (!esISO(f.desde)) f.desde = DEFECTO.desde;
  if (!esISO(f.hasta)) f.hasta = DEFECTO.hasta;
  if (f.desde > f.hasta) [f.desde, f.hasta] = [f.hasta, f.desde];
  if (f.hasta > DATOS_AL) f.hasta = DATOS_AL;
  if (f.desde > f.hasta) f.desde = f.hasta;
  const tope = new Date(aFecha(f.hasta)); tope.setDate(tope.getDate() - 730);   // como mucho 2 años de días
  if (f.desde < aISO(tope)) f.desde = aISO(tope);

  const esDefecto = Object.keys(f).every(k => f[k] === DEFECTO[k]);
  const otros = ['origen', 'sucursal', 'canal', 'responsable'].map(k => f[k]).join('|');
  const factor = otros === 'Plex|||' ? 1 : 0.25 + rnd(hash(otros))() * 0.7;

  const diario = [];
  for (let d = aFecha(f.desde); d <= aFecha(f.hasta); d.setDate(d.getDate() + 1)) {
    const x = dia(d);
    diario.push({ fecha: aISO(d), semana: semana(d), venta: Math.round(x.venta * factor), unidades: Math.round(x.u * factor), tickets: Math.round(x.t * factor) });
  }

  const sum = k => diario.reduce((s, x) => s + x[k], 0);
  const ult = diario[diario.length - 1];
  const r = rnd(hash(JSON.stringify(f)));
  const jitter = v => v == null ? null : Math.round((v + (r() - 0.5) * 12) * 10) / 10;
  const vars = k => Object.fromEntries(Object.entries(METRICAS_BASE[k].var).map(([c, v]) => [c, jitter(v)]));
  const metricas = esDefecto ? METRICAS_BASE : {
    unidades: { valor: sum('unidades'), ayer: ult.unidades, var: vars('unidades') },
    venta:    { valor: sum('venta'),    ayer: ult.venta,    var: vars('venta') },
    tickets:  { valor: sum('tickets'),  ayer: ult.tickets,  var: vars('tickets') },
    promedio: { valor: Math.round(sum('venta') / sum('tickets')), ayer: Math.round(ult.venta / ult.tickets), var: vars('promedio') },
  };

  return { desde: f.desde, hasta: f.hasta, metricas, diario };
}

/* ── /api/resumen (tarjeta del Data Hub) ──────────────────────────── */
const INICIO = new Date().toISOString();   // «datosDe»: hora de la última carga buena
// Hora de Argentina (UTC-3, sin horario de verano) en ISO, igual que el Gerencial
const horaAR = d => new Date(new Date(d).getTime() - 3 * 3600e3).toISOString().slice(0, 19) + '-03:00';
function unidadesEntre(d0, d1) {
  let s = 0;
  for (let d = aFecha(d0); d <= aFecha(d1); d.setDate(d.getDate() + 1)) s += dia(d).u;
  return Math.round(s);
}
function resumen() {
  const k = kpis(new URLSearchParams(DEFECTO));          // la vista por defecto: mismos números que las tarjetas
  const M = k.metricas, n = v => (v == null ? null : Math.round(v));
  const fin = aFecha(DATOS_AL), meses = [];
  for (let i = 11; i >= 0; i--) {
    const ini = new Date(fin.getFullYear(), fin.getMonth() - i, 1);
    const ultimo = i === 0 ? fin : new Date(ini.getFullYear(), ini.getMonth() + 1, 0);
    const antIni = new Date(ini.getFullYear() - 1, ini.getMonth(), 1);
    const antFin = new Date(ultimo.getFullYear() - 1, ultimo.getMonth(), ultimo.getDate());   // en el mes en curso, los mismos días del año anterior
    const actual = i === 0;
    meses.push({
      mes: aISO(ini).slice(0, 7),
      unidades: actual ? n(M.unidades.valor) : unidadesEntre(aISO(ini), aISO(ultimo)),
      unidadesAnt: actual ? n(M.unidades.valor / (1 + M.unidades.var.mmaa / 100)) : unidadesEntre(aISO(antIni), aISO(antFin)),
    });
  }
  return {
    actualizado: horaAR(INICIO),
    periodo: k.hasta.slice(0, 7),
    ventaMes: n(M.venta.valor),
    variacion: M.venta.var.mmaa == null ? null : Math.round(M.venta.var.mmaa * 10) / 10,
    tickets: n(M.tickets.valor),
    ticketPromedio: n(M.promedio.valor),
    mesParcial: k.hasta < aISO(new Date(fin.getFullYear(), fin.getMonth() + 1, 0)),
    meses,
  };
}

/* ── Respuesta de cada ruta: { status, body } ─────────────────────── */
// env: { entorno, actualizando, sinConexion, falla } (en el mock salen de las variables MOCK_*)
function responder(ruta, params, env) {
  env = env || {};
  const q = params instanceof URLSearchParams ? params : new URLSearchParams(params || '');
  if (ruta === '/api/health') return { status: 200, body: { ok: true } };
  if (ruta === '/api/estado') {
    const estado = env.sinConexion ? 'sin_conexion' : env.actualizando ? 'actualizando' : 'conectado';
    return { status: 200, body: { estado, entorno: env.entorno || 'prod', datosDe: INICIO, ultimoOk: INICIO, ultimoFallo: estado === 'sin_conexion' ? new Date().toISOString() : null, mock: true } };
  }
  if (ruta === '/api/filtros') return { status: 200, body: FILTROS };
  if (ruta === '/api/resumen') {
    if (env.falla) return { status: 500, body: { error: 'No se pudo armar el resumen: falla simulada (MOCK_FALLA=1)' } };
    return { status: 200, body: resumen() };
  }
  if (ruta === '/api/kpis') {
    if (env.falla) return { status: 503, body: { error: 'El Data Warehouse se está actualizando o no responde (se carga a la 1, 7, 13 y 19 h). Probá de nuevo en unos minutos.' } };
    return { status: 200, body: kpis(q) };
  }
  return { status: 404, body: { error: 'No existe ' + ruta } };
}

const API = { responder, DATOS_AL };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else raiz.DATOS_MOCK = API;
})(typeof window !== 'undefined' ? window : globalThis);
