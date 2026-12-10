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
  unidades: { valor: sumaNov(1),               ayer: ultNov[1],               var: { mmaa: -2.4, ma: -5.1, meta1: 1.3,  meta3: -0.6 } },
  venta:    { valor: sumaNov(2) * TICKET_PROM, ayer: ultNov[2] * TICKET_PROM, var: { mmaa: 33.8, ma: -1.9, meta1: 4.2,  meta3: 1.8 } },
  tickets:  { valor: sumaNov(2),               ayer: ultNov[2],               var: { mmaa: -1.7, ma: -4.3, meta1: null, meta3: null } },
  promedio: { valor: TICKET_PROM,              ayer: TICKET_PROM,             var: { mmaa: 36.1, ma: 2.5,  meta1: null, meta3: null } },
};

// «Responsable» del Power BI = zonal (Info Farmacias, 24/11). Nombres inventados.
// Zonales con nombre y apellido, como vienen del DW (Responsable). Nombres INVENTADOS.
const ZONALES = ['Laura Benítez (mock)', 'Martín Ferreyra (mock)', 'Sofía Quiroga (mock)', 'Diego Paredes (mock)'];
const FILTROS = {
  actualizado: DATOS_AL, ultimoDato: DATOS_AL,
  origen: ['Online (mock)', 'Plex'],
  // 24 sucursales (para ver el buscador) y una sin nombre, como pasa en el DW (se muestra «Farmacia 87»)
  sucursal: [...Array.from({ length: 24 }, (_, i) => ({ id: String(101 + i), nombre: `Sucursal ${String(i + 1).padStart(2, '0')} (mock)`, tipo: 'Farmacia' })), { id: '87', nombre: '87', tipo: 'Farmacia' }],
  canal: ['Delivery (mock)', 'Mostrador (mock)'],
  responsable: ZONALES,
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
  // Hacia atrás: precios más bajos (≈ 2,8 % por mes, como la inflación) y un poco más de volumen,
  // así las comparaciones contra el año anterior se parecen a las reales (pesos arriba, unidades abajo).
  const m = Math.max(0, mesesAtras(f)), precio = Math.pow(0.972, m), vol = 1 + 0.03 * m / 12;
  return { u: u * j * vol, t: t * j * vol, venta: t * j * vol * TICKET_PROM * (0.9 + r() * 0.2) * precio };
}
const mesesAtras = f => (2026 - f.getFullYear()) * 12 + (10 - f.getMonth());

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

  // S/K (01/12): saca el kiosco SOLO de las unidades (~7 %, como Plex en nov-2026). Venta y tickets igual.
  const sinKiosco = q.get('sinKiosco') === '1';
  if (!sinKiosco) return { desde: f.desde, hasta: f.hasta, sinKiosco, metricas, diario };
  const SK = 0.93;
  const u = metricas.unidades;
  return {
    desde: f.desde, hasta: f.hasta, sinKiosco,
    metricas: Object.assign({}, metricas, { unidades: Object.assign({}, u, { valor: Math.round(u.valor * SK), ayer: Math.round(u.ayer * SK) }) }),
    diario: diario.map(x => Object.assign({}, x, { unidades: Math.round(x.unidades * SK) })),
  };
}

/* ── /api/cumplimiento (Objetivos x Tienda) ───────────────────────── */
// Líneas (unidad de negocio) y clases con nombres genéricos de farmacia. Kiosco = toda la unidad de
// negocio Alimentos y Bebidas (como el DAX «Venta Unidades_S/K»): con S/K se sacan sus UNIDADES; su venta queda.
// pu / pv: peso de la línea en unidades / en pesos. Alimentos y Bebidas sin meta en unidades (como en el BI).
const LINEAS = [
  { n: 'FARMACIA', pu: 0.62, pv: 0.86, clases: [['ETICOS MED', 5], ['OTC MED', 2], ['RESTO FARMA', 2], ['NUTRICION', 0.4], ['SUPLEMENTOS', 0.6], ['OTX MED', 0.6]] },
  { n: 'PERFUMERIA', pu: 0.14, pv: 0.06, clases: [['HIGIENE PERSONAL', 3], ['CAPILARES', 2], ['FRAGANCIAS', 0.6]] },
  { n: 'DERMOCOSMETICA', pu: 0.02, pv: 0.04, clases: [['FACIALES', 2], ['SOLARES', 1], ['CREMAS DE BELLEZA', 1.4]] },
  { n: 'ALIMENTOS Y BEBIDAS', pu: 0.09, pv: 0.01, sinMetaU: true, clases: [['GOLOSINAS', 3, true], ['GALLETAS Y SNACKS', 1.5, true], ['BEBIDAS', 1, true]] },
  { n: 'HOGAR', pu: 0.02, pv: 0.005, clases: [['HOGAR', 1]] },
  { n: 'VARIOS', pu: 0.11, pv: 0.025, clases: [['ACCESORIOS NOMED', 2], ['PAÑUELITOS', 1], ['BOLSAS', 1.2]] },
];
const r1 = v => Math.round(v * 10) / 10;
// Suma de nodos hijos. La variación de un nodo compara solo lo que tiene meta (como el semáforo de banderas).
function agregar(hijos) {
  const s = { unidades: 0, venta: 0, baseU: 0, baseV: 0, metaU: [0, 0, 0], metaV: [0, 0, 0], conMetaU: false, conMetaV: false };
  for (const h of hijos) {
    s.unidades += h.unidades; s.venta += h.venta;
    if (h._mu) { s.conMetaU = true; s.baseU += h._bu; h._mu.forEach((m, i) => { s.metaU[i] += m; }); }
    if (h._mv) { s.conMetaV = true; s.baseV += h._bv; h._mv.forEach((m, i) => { s.metaV[i] += m; }); }
  }
  return nodo({ unidades: s.unidades, venta: s.venta, mu: s.conMetaU ? s.metaU : null, mv: s.conMetaV ? s.metaV : null, bu: s.baseU, bv: s.baseV });
}
function nodo({ unidades, venta, mu, mv, bu, bv }) {
  const vr = (base, metas) => metas ? metas.map(m => (m ? r1((base / m - 1) * 100) : null)) : [null, null, null];
  return {
    unidades: Math.round(unidades), venta: Math.round(venta),
    obj: { unidades: mu ? Math.round(mu[0]) : null, venta: mv ? Math.round(mv[0]) : null },   // Meta 1
    var: { unidades: vr(bu == null ? unidades : bu, mu), venta: vr(bv == null ? venta : bv, mv) },
    _mu: mu, _mv: mv, _bu: bu == null ? unidades : bu, _bv: bv == null ? venta : bv,
  };
}
const limpiar = n => { delete n._mu; delete n._mv; delete n._bu; delete n._bv; (n.hijos || []).forEach(limpiar); return n; };

// Tiendas con zonal y cluster, según los filtros Sucursales y Responsable
function tiendasDe(q) {
  const sel = (q.get('sucursal') || '').split(',').filter(Boolean);
  const resp = (q.get('responsable') || '').split(',').filter(Boolean);
  let ts = FILTROS.sucursal.map((s, i) => ({ id: s.id, nombre: /^\d+$/.test(s.nombre) ? 'Farmacia ' + s.nombre : s.nombre, zonal: ZONALES[i % ZONALES.length], cluster: 'ABCD'[hash('c' + s.id) % 4] }));
  if (sel.length) ts = ts.filter(t => sel.includes(t.id));
  if (resp.length) ts = ts.filter(t => resp.includes(t.zonal));
  return ts;
}
const pesoTienda = t => 0.5 + rnd(hash('t' + t.id))();

function cumplimiento(q) {
  const k = kpis(q);                                   // totales del rango y filtros (los mismos del Dashboard)
  const sk = q.get('sinKiosco') === '1';
  const tiendas = tiendasDe(q);

  // 1) valores crudos por tienda × clase, 2) se escalan para que sumen el total del Dashboard
  const filas = [];
  for (const t of tiendas) {
    const pt = 0.5 + rnd(hash('t' + t.id))();
    for (const L of LINEAS) {
      const pesoClases = L.clases.reduce((s, c) => s + c[1], 0);
      for (const [nombre, peso, kiosco] of L.clases) {
        const j = 0.75 + rnd(hash(t.id + nombre))() * 0.5;
        filas.push({ t, L, nombre, kiosco: !!kiosco, u: pt * L.pu * peso / pesoClases * j, v: pt * L.pv * peso / pesoClases * j });
      }
    }
  }
  const su = filas.reduce((s, f) => s + (sk && f.kiosco ? 0 : f.u), 0) || 1, sv = filas.reduce((s, f) => s + f.v, 0) || 1;
  const fu = k.metricas.unidades.valor / su, fv = k.metricas.venta.valor / sv;

  const clase = f => {
    const u = sk && f.kiosco ? 0 : f.u * fu, v = f.v * fv;   // S/K: solo las unidades
    const d = rnd(hash(f.t.id + f.nombre + 'meta' + q.get('desde') + q.get('hasta')));
    const vu = (d() - 0.45) * 0.24, vv = (d() - 0.45) * 0.24;      // Meta 1 entre −10 % y +13 % del real
    const escalon = m => [m, m * 1.018, m * 1.036];                  // Meta 2 y 3, cada una más exigente
    return Object.assign(nodo({ unidades: u, venta: v, mu: f.L.sinMetaU ? null : escalon(u / (1 + vu)), mv: escalon(v / (1 + vv)) }), { nombre: f.nombre, kiosco: f.kiosco });
  };

  const zonales = ZONALES.map(z => {
    const ts = tiendas.filter(t => t.zonal === z).map(t => {
      const lineas = LINEAS.map(L => {
        const cs = filas.filter(f => f.t === t && f.L === L).map(clase);
        return cs.length ? Object.assign(agregar(cs), { nombre: L.n, hijos: cs }) : null;
      }).filter(Boolean);
      return Object.assign(agregar(lineas), { id: t.id, nombre: t.nombre, cluster: t.cluster, hijos: lineas });
    });
    return ts.length ? Object.assign(agregar(ts), { nombre: z, tiendas: ts.length, hijos: ts }) : null;
  }).filter(Boolean);

  const total = Object.assign(agregar(zonales), { nombre: 'Total compañía', tiendas: tiendas.length });
  zonales.forEach(limpiar); limpiar(total);
  return { desde: k.desde, hasta: k.hasta, sinKiosco: sk, total, zonales };
}

/* ── Utilidades para meses ───────────────────────────────────────── */
const factorDe = q => { const o = ['origen', 'sucursal', 'canal', 'responsable'].map(k => q.get(k) || '').join('|'); return o === 'Plex|||' ? 1 : 0.25 + rnd(hash(o))() * 0.7; };
function sumaDias(d0, d1) { let u = 0, t = 0, v = 0; for (let d = aFecha(d0); d <= aFecha(d1); d.setDate(d.getDate() + 1)) { const x = dia(d); u += x.u; t += x.t; v += x.venta; } return { u, t, v }; }
const pct = (a, b) => (b ? r1((a / b - 1) * 100) : null);
const menosUnAnio = s => { const f = aFecha(s); return aISO(new Date(f.getFullYear() - 1, f.getMonth(), f.getDate())); };
function rangoMes(y, m, tope) { const ini = aISO(new Date(y, m, 1)); let fin = aISO(new Date(y, m + 1, 0)); if (fin > tope) fin = tope; return [ini, fin]; }
// Los 12 meses que terminan en el mes de «hasta» (el último, cortado en «hasta»)
function doceMeses(hasta) { const h = aFecha(hasta), out = []; for (let i = 11; i >= 0; i--) { const y = new Date(h.getFullYear(), h.getMonth() - i, 1); out.push(rangoMes(y.getFullYear(), y.getMonth(), hasta)); } return out; }
const sinAcentos = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/* ── /api/mensual (Resumen KPI): mes a mes del año de «hasta» contra el año anterior ── */
function mensual(q) {
  const k = kpis(q), fac = factorDe(q), h = aFecha(k.hasta), y = h.getFullYear(), meses = [];
  for (let m = 0; m <= h.getMonth(); m++) {
    const [a, b] = rangoMes(y, m, k.hasta);          // el mes en curso, hasta «hasta» (y el año anterior, los mismos días)
    const act = sumaDias(a, b), ant = sumaDias(menosUnAnio(a), menosUnAnio(b)), r = rnd(hash('rec' + a));
    const serie = (x, z) => ({ valor: Math.round(x * fac), ant: Math.round(z * fac), var: pct(x, z) });
    meses.push({ mes: a.slice(0, 7), venta: serie(act.v, ant.v), unidadesSK: serie(act.u * 0.86, ant.u * 0.86), tickets: serie(act.t, ant.t), recetas: serie(act.t * 0.6 * (0.97 + r() * 0.1), ant.t * 0.6 * (0.9 + r() * 0.08)) });
  }
  const ytd = key => pct(meses.reduce((s, x) => s + x[key].valor, 0), meses.reduce((s, x) => s + x[key].ant, 0));
  return { anio: y, hasta: k.hasta, meses, ytd: { venta: ytd('venta'), unidadesSK: ytd('unidadesSK'), tickets: ytd('tickets'), recetas: ytd('recetas') } };
}

/* ── /api/benchmark (Bench Tiendas + Benchmark Tienda/Catman) ──────── */
function benchmark(q) {
  const k = kpis(q), cl = q.get('cluster') || '', todas = tiendasDe(q);
  const W = todas.reduce((s, t) => s + pesoTienda(t), 0) || 1;
  const ts = todas.filter(t => !cl || t.cluster === cl), parte = ts.reduce((s, t) => s + pesoTienda(t), 0) / W;
  const U = k.metricas.unidades.valor, V = k.metricas.venta.valor;
  const tiendas = ts.map(t => {
    const p = pesoTienda(t) / W, r = rnd(hash('b' + t.id + k.desde + k.hasta)), v = () => r1((r() - 0.5) * 14);
    const unidades = Math.round(U * p), venta = Math.round(V * p * (0.85 + r() * 0.3)), tickets = Math.round(unidades / (1.45 + r() * 0.5));
    return { id: t.id, nombre: t.nombre, zonal: t.zonal, cluster: t.cluster, unidades, venta, tickets,
      ticketProm: Math.round(venta / tickets), pesosPorUnidad: Math.round(venta / unidades), unidadesPorTicket: Math.round(unidades / tickets * 100) / 100,
      var: { unidades: { week: v(), ma: v(), mmaa: r1(v() - 3), meta1: v() }, venta: { week: v(), ma: v(), mmaa: r1(v() + 35), meta1: v() } } };
  });
  const clases = [];
  for (const L of LINEAS) {
    const pc = L.clases.reduce((s, c) => s + c[1], 0);
    for (const [nombre, peso] of L.clases) {
      const r = rnd(hash('cl' + nombre + k.desde + k.hasta + cl)), v = () => r1((r() - 0.5) * 16);
      clases.push({ linea: L.n, nombre, unidades: Math.round(U * parte * L.pu * peso / pc * (0.9 + r() * 0.2)), venta: Math.round(V * parte * L.pv * peso / pc * (0.9 + r() * 0.2)),
        var: { unidades: { week: v(), ma: v() }, venta: { week: v(), ma: v() } } });
    }
  }
  const s = (l, key) => l.reduce((a, x) => a + x[key], 0);
  return { desde: k.desde, hasta: k.hasta, cluster: cl, tiendas, clases, total: { unidades: s(tiendas, 'unidades'), venta: s(tiendas, 'venta'), tickets: s(tiendas, 'tickets') } };
}

/* ── Productos y laboratorios (genéricos, inventados) ─────────────── */
const LABS = ['Austral', 'Andino', 'del Plata', 'Pampa', 'Litoral', 'Cuyo', 'Patagonia', 'Norte', 'Delta', 'Sierra', 'Río', 'Valle'].map(x => `Laboratorio ${x} (mock)`);
// [descripción, clase, laboratorio, peso en unidades, precio]
const PRODUCTOS = [
  ['Amoxicilina 500 mg caps. x 16', 'ETICOS MED', 0, 5, 9800], ['Omeprazol 20 mg caps. x 14', 'ETICOS MED', 1, 6, 7200], ['Enalapril 10 mg comp. x 30', 'ETICOS MED', 2, 4, 6100],
  ['Losartán 50 mg comp. x 30', 'ETICOS MED', 3, 5, 8900], ['Metformina 850 mg comp. x 30', 'ETICOS MED', 0, 4, 7600], ['Atorvastatina 20 mg comp. x 30', 'ETICOS MED', 4, 4, 15400],
  ['Levotiroxina 50 mcg comp. x 50', 'ETICOS MED', 5, 3, 11200], ['Salbutamol aerosol 200 dosis', 'ETICOS MED', 6, 2, 13900],
  ['Paracetamol 500 mg comp. x 16', 'OTC MED', 1, 9, 2900], ['Ibuprofeno 400 mg caps. blandas x 10', 'OTC MED', 2, 10, 4300], ['Ibuprofeno 600 mg comp. x 10', 'OTC MED', 7, 6, 5100],
  ['Loratadina 10 mg comp. x 10', 'OTC MED', 8, 4, 4700], ['Diclofenac gel 1 % x 60 g', 'OTC MED', 3, 3, 6900], ['Antiácido masticable x 12', 'OTC MED', 9, 3, 3500], ['Descongestivo nasal 15 ml', 'OTC MED', 10, 2, 5600],
  ['Alcohol en gel 250 ml', 'RESTO FARMA', 11, 4, 3100], ['Gasas estériles x 10', 'RESTO FARMA', 4, 2, 2400], ['Apósitos adhesivos x 20', 'RESTO FARMA', 5, 3, 2800], ['Termómetro digital', 'RESTO FARMA', 6, 1, 9900],
  ['Leche infantil etapa 1 x 800 g', 'NUTRICION', 7, 1.5, 38900], ['Leche infantil etapa 2 brick x 200 ml', 'NUTRICION', 7, 2.5, 2900], ['Suplemento nutricional líquido x 220 ml', 'NUTRICION', 8, 1, 6400],
  ['Vitamina C 1 g efervescente x 10', 'SUPLEMENTOS', 9, 2, 5200], ['Magnesio + B6 comp. x 30', 'SUPLEMENTOS', 10, 1.5, 8700], ['Colágeno en polvo 300 g', 'SUPLEMENTOS', 11, 0.8, 21500],
  ['Jarabe para la tos 120 ml', 'OTX MED', 0, 2, 7300],
  ['Pasta dental 90 g', 'HIGIENE PERSONAL', 1, 6, 2600], ['Cepillo dental medio', 'HIGIENE PERSONAL', 2, 3, 2200], ['Jabón líquido 300 ml', 'HIGIENE PERSONAL', 3, 3, 3300], ['Desodorante aerosol 150 ml', 'HIGIENE PERSONAL', 4, 4, 4100],
  ['Toallitas húmedas x 50', 'HIGIENE PERSONAL', 5, 3, 2700], ['Shampoo anticaspa 400 ml', 'CAPILARES', 6, 2, 6800], ['Acondicionador 400 ml', 'CAPILARES', 6, 1.5, 6500], ['Colonia 100 ml', 'FRAGANCIAS', 7, 0.6, 18900],
  ['Crema facial hidratante 50 ml', 'FACIALES', 8, 0.8, 24500], ['Agua micelar 200 ml', 'FACIALES', 9, 1, 12900], ['Protector solar FPS 50 200 ml', 'SOLARES', 10, 0.9, 27900], ['Crema corporal 400 ml', 'CREMAS DE BELLEZA', 11, 1, 9800],
  ['Chocolate con leche 100 g', 'GOLOSINAS', 0, 4, 2300], ['Caramelos de menta x 20', 'GOLOSINAS', 1, 3, 900], ['Galletitas de agua 150 g', 'GALLETAS Y SNACKS', 2, 3, 1400], ['Agua mineral 500 ml', 'BEBIDAS', 3, 4, 1100],
  ['Bebida isotónica 500 ml', 'BEBIDAS', 4, 2, 1900], ['Repelente de insectos aerosol 165 ml', 'HOGAR', 5, 1, 6900], ['Pañales talle G x 30', 'ACCESORIOS NOMED', 6, 1.5, 19800], ['Pañuelos descartables x 10', 'PAÑUELITOS', 7, 3, 700], ['Pilas AA x 2', 'KIOSCO', 8, 1.2, 3900],
].map(([descripcion, clase, lab, peso, precio], i) => ({ id: String(5000 + i), descripcion, clase, laboratorio: LABS[lab], peso, precio }));
const PESO_PROD = PRODUCTOS.reduce((s, p) => s + p.peso, 0);
// Los productos del catálogo son el 35 % de las unidades; con el resto se arman los totales por laboratorio
function unidadesProducto(p, U, sem) { return Math.round(U * 0.35 * p.peso / PESO_PROD * (0.85 + rnd(hash(p.id + sem))() * 0.3)); }

function buscarProductos(q) {
  const k = kpis(q), U = k.metricas.unidades.valor, t = sinAcentos(q.get('q')).trim();
  // por=laboratorio (02/12): busca solo en el nombre del laboratorio
  const texto = p => q.get('por') === 'laboratorio' ? p.laboratorio : p.descripcion + ' ' + p.laboratorio + ' ' + p.clase;
  const lista = PRODUCTOS.filter(p => !t || sinAcentos(texto(p)).includes(t))
    .map(p => ({ id: p.id, descripcion: p.descripcion, laboratorio: p.laboratorio, clase: p.clase, unidades: unidadesProducto(p, U, k.desde + k.hasta) }))
    .sort((a, b) => b.unidades - a.unidades);
  return { q: q.get('q') || '', total: lista.length, productos: lista.slice(0, 20) };
}

function producto(q) {
  const p = PRODUCTOS.find(x => x.id === q.get('id'));
  if (!p) return null;
  const k = kpis(q), sem = k.desde + k.hasta, U = unidadesProducto(p, k.metricas.unidades.valor, sem), ts = tiendasDe(q);
  const W = ts.reduce((s, t) => s + pesoTienda(t), 0) || 1, r = rnd(hash('p' + p.id + sem)), v = () => r1((r() - 0.5) * 30);
  const tiendas = ts.map(t => ({ id: t.id, nombre: t.nombre, zonal: t.zonal, cluster: t.cluster, unidades: Math.round(U * pesoTienda(t) / W * (0.7 + r() * 0.6)), var: { ma: v(), mmaa: v() } }));
  const unidades = tiendas.reduce((s, x) => s + x.unidades, 0);
  // Curva por dia (10/12): reparte las unidades del producto como el diario del tablero; el año anterior, al azar.
  const totDia = k.diario.reduce((s, d) => s + d.unidades, 0) || 1;
  const tSel = q.get('tienda') && tiendas.find(t => t.id === q.get('tienda'));   // tienda=: la curva de esa farmacia
  const base = q.get('tienda') ? (tSel ? tSel.unidades : 0) : unidades;
  const serie = k.diario.map(d => { const u = Math.round(base * d.unidades / totDia), a = Math.round(u * (0.75 + r() * 0.4));
    return { fecha: d.fecha, unidades: u, venta: Math.round(u * p.precio), unidadesAnt: a, ventaAnt: Math.round(a * p.precio * 0.7) }; });
  return { desde: k.desde, hasta: k.hasta, producto: { id: p.id, descripcion: p.descripcion, laboratorio: p.laboratorio, clase: p.clase, unidades, venta: Math.round(unidades * p.precio), var: { ma: v(), mmaa: v() } }, tiendas, tienda: q.get('tienda') || null, serie };
}

/* ── /api/farmacias (Info Farmacias, 02/12): maestro de farmacias + venta del rango ── */
// En el DW sale de comercial.VW_Dim_Farmacia (código, nombre, zonal, cluster, tipo, origen, piloto) y de la memoria de venta.
function farmacias(q) {
  const k = kpis(q), U = k.metricas.unidades.valor, V = k.metricas.venta.valor, ts = tiendasDe(q);
  const W = ts.reduce((s, t) => s + pesoTienda(t), 0) || 1;
  const filas = ts.map((t, i) => {
    const r = rnd(hash('f' + t.id + k.desde + k.hasta)), p = pesoTienda(t) / W, v = () => r1((r() - 0.5) * 20);
    const sinCluster = t.id === '87';   // como en el DW: hay farmacias sin cluster
    return { id: t.id, nombre: t.nombre, zonal: t.zonal, cluster: sinCluster ? null : t.cluster,
      tipo: i % 5 === 4 ? 'Nueva' : 'Historica', origen: 'Plex', piloto: i % 7 === 0 ? null : 'No Piloto',   // como en el DW (03/12)
      unidades: Math.round(U * p), venta: Math.round(V * p * (0.85 + r() * 0.3)), var: { unidades: v(), venta: r1(v() + 30) } };
  });
  return { desde: k.desde, hasta: k.hasta, sinKiosco: !!k.sinKiosco, farmacias: filas };
}

/* ── /api/variaciones (Producto): top 20 de caídas y de crecimiento contra el año anterior ── */
function variaciones(q) {
  const k = kpis(q), sem = k.desde + k.hasta, U = k.metricas.unidades.valor;
  const filas = PRODUCTOS.map(p => {
    const u = unidadesProducto(p, U, sem), v = (rnd(hash('v' + p.id + sem))() - 0.5) * 0.8, ant = Math.round(u / (1 + v));
    return { id: p.id, descripcion: p.descripcion, laboratorio: p.laboratorio, clase: p.clase, unidades: u, unidadesAnt: ant, dif: u - ant, var: pct(u, ant) };
  });
  // Como en el Power BI: una fila sin descripción que concentra una caída grande (dato a corregir en el DW)
  const sd = Math.round(U * 0.02);
  filas.push({ id: null, descripcion: '', laboratorio: '', clase: '', unidades: sd, unidadesAnt: sd * 3, dif: -sd * 2, var: pct(sd, sd * 3), sinDescripcion: true });
  const ts = tiendasDe(q).map(t => { const r = rnd(hash('vt' + t.id + sem)), v = r1((r() - 0.62) * 30); const u = Math.round(U * pesoTienda(t) / 40), a = Math.round(u / (1 + v / 100)); return { id: t.id, nombre: t.nombre, zonal: t.zonal, unidades: u, unidadesAnt: a, var: v, dif: u - a }; });
  return { desde: k.desde, hasta: k.hasta,
    caidas: filas.filter(f => f.dif < 0).sort((a, b) => a.dif - b.dif).slice(0, 20),
    crecimiento: filas.filter(f => f.dif > 0).sort((a, b) => b.dif - a.dif).slice(0, 20),
    tiendas: ts.sort((a, b) => a.var - b.var) };
}

/* ── /api/laboratorios (Laboratorio): rango elegido + serie de 12 meses ── */
function laboratorios(q) {
  const k = kpis(q), fac = factorDe(q), meses = doceMeses(k.hasta), sem = k.desde + k.hasta;
  const totMes = meses.map(([a, b]) => sumaDias(a, b).u * fac);
  const peso = LABS.map((l, i) => 1 + PRODUCTOS.filter(p => p.laboratorio === l).reduce((s, p) => s + p.peso, 0) / 3 + (i % 3) * 0.4);
  const W = peso.reduce((a, b) => a + b, 0);
  const labs = LABS.map((nombre, i) => {
    const r = rnd(hash('lab' + nombre + sem)), v = () => r1((r() - 0.5) * 30), sh = peso[i] / W * 0.9;
    const unidades = Math.round(k.metricas.unidades.valor * sh), venta = Math.round(k.metricas.venta.valor * sh * (0.7 + r() * 0.6));
    return { nombre, unidades, venta, var: { ma: v(), mmaa: v(), ventaMmaa: r1(v() + 35) }, serie: totMes.map((t, j) => Math.round(t * sh * (0.85 + rnd(hash(nombre + j))() * 0.3))) };
  }).sort((a, b) => b.unidades - a.unidades);
  // Tops de caídas y crecimiento contra el año anterior (02/12), como /api/variaciones pero por laboratorio
  const tops = labs.map(l => { const ant = Math.round(l.unidades / (1 + l.var.mmaa / 100)); return { nombre: l.nombre, unidades: l.unidades, unidadesAnt: ant, dif: l.unidades - ant, var: l.var.mmaa }; });
  return { desde: k.desde, hasta: k.hasta, meses: meses.map(m => m[0].slice(0, 7)), laboratorios: labs,
    caidas: tops.filter(f => f.dif < 0).sort((a, b) => a.dif - b.dif).slice(0, 20),
    crecimiento: tops.filter(f => f.dif > 0).sort((a, b) => b.dif - a.dif).slice(0, 20) };
}

/* ── /api/categorias (MDM + Categorias): unidad de negocio › clase, mes a mes ── */
function categorias(q) {
  const k = kpis(q), fac = factorDe(q), meses = doceMeses(k.hasta);
  const tot = meses.map(([a, b]) => { const x = sumaDias(a, b); return { u: x.u * fac, v: x.v * fac }; });
  const lineas = [...LINEAS, { n: 'NO CATEGORIZADO', pu: 0.03, pv: 0.008, clases: [['(sin clase)', 1]] }];   // como en el Power BI
  const suma = (l, key) => meses.map((_, j) => l.reduce((s, x) => s + x[key][j], 0));
  const filas = lineas.map(L => {
    const pc = L.clases.reduce((s, c) => s + c[1], 0);
    const hijos = L.clases.map(([nombre, peso]) => {
      const j = mm => 0.85 + rnd(hash(nombre + mm))() * 0.3;
      return { nombre, unidades: tot.map((t, i) => Math.round(t.u * L.pu * peso / pc * j('u' + i))), venta: tot.map((t, i) => Math.round(t.v * L.pv * peso / pc * j('v' + i))), var: { unidades: r1((rnd(hash('vu' + nombre))() - 0.55) * 20), venta: r1((rnd(hash('vv' + nombre))() - 0.3) * 60) } };
    });
    return { nombre: L.n, unidades: suma(hijos, 'unidades'), venta: suma(hijos, 'venta'), var: { unidades: r1((rnd(hash('lu' + L.n))() - 0.55) * 16), venta: r1((rnd(hash('lv' + L.n))() - 0.3) * 50) }, hijos };
  });
  const total = { unidades: suma(filas, 'unidades'), venta: suma(filas, 'venta') };
  // tot = suma de los 12 meses de cada fila (la arma la API, no el front)
  const conTot = n => { n.tot = { unidades: n.unidades.reduce((a, b) => a + b, 0), venta: n.venta.reduce((a, b) => a + b, 0) }; (n.hijos || []).forEach(conTot); return n; };
  return { desde: k.desde, hasta: k.hasta, meses: meses.map(m => m[0].slice(0, 7)), filas: filas.map(conTot), total: conTot(total) };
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
  const DATOS = { '/api/cumplimiento': cumplimiento, '/api/mensual': mensual, '/api/benchmark': benchmark, '/api/productos': buscarProductos,
    '/api/producto': producto, '/api/variaciones': variaciones, '/api/laboratorios': laboratorios, '/api/categorias': categorias, '/api/farmacias': farmacias };
  if (DATOS[ruta]) {
    if (env.falla) return { status: 503, body: { error: 'El Data Warehouse se está actualizando o no responde (se carga a la 1, 7, 13 y 19 h). Probá de nuevo en unos minutos.' } };
    const body = DATOS[ruta](q);
    return body ? { status: 200, body } : { status: 404, body: { error: 'No se encontró el producto' } };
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
