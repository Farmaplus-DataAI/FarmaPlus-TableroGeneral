const ventas = require('./ventas');
const memoria = require('./memoria');
const udn = require('./memoria-udn');
const { util: D } = require('./dashboard');
const U = ventas.util;

// Ranking de tiendas (Bench Tiendas + Benchmark Tienda/Catman, 09/12/2026): GET /api/benchmark.
// - tiendas: una fila por farmacia con venta en el rango y los filtros del tablero (memoria de
//   totales): unidades, venta, tickets, ticket promedio, $ por unidad y unidades por ticket, con la
//   variacion de la semana, el mes anterior y el año anterior. Meta 1 en null hasta los objetivos.
// - clases: unidad de negocio › clase de esas farmacias (memoria de unidad de negocio), con la
//   variacion de la semana y del mes anterior. Mientras esa memoria se arma, clases = [] y
//   clasesAviso explica por que (la tabla de tiendas igual se muestra).
// Semana (#Week del Power BI, definicion a confirmar): los 7 dias que terminan en «hasta» contra
// los 7 anteriores. cluster=A..E filtra por el cluster del maestro (comercial.VW_Dim_Farmacia).
// sinKiosco=1: como en el Dashboard, solo en las unidades de las tiendas (regla de origen).

async function benchmark(q) {
  if (!memoria.lista()) throw D.cargando();
  const { tope, hasta } = await D.hastaValido(q);
  const m = memoria.resumen();
  let desde = U.FECHA.test(q.desde || '') && q.desde <= hasta ? q.desde : hasta.slice(0, 8) + '01';
  if (U.diasEntre(desde, hasta) >= 730) desde = U.sumarDias(hasta, -729);
  if (desde < m.desde) desde = m.desde;
  const cluster = /^[A-Z]$/.test(q.cluster || '') ? q.cluster : '';   // el maestro tiene A a E

  const [nombres, z, info] = await Promise.all([
    D.sinEsperar(ventas.sucursales(), new Map(), 'Farmacias'),
    D.sinEsperar(ventas.zonales(), null, 'Zonales'),
    D.sinEsperar(ventas.infoFarmacias(), new Map(), 'Info farmacias')]);

  // Seleccion del tablero; con cluster, solo sus farmacias (tambien para las clases).
  const ids = memoria.valores(U.sumarDias(tope, -89), tope).sucursal;
  const sel = await D.seleccion(q, ids);
  if (cluster) {
    let suyas = ids.filter(id => (info.get(id) || {}).cluster === cluster);
    if (sel.sucursal) suyas = suyas.filter(id => sel.sucursal.includes(id));
    sel.sucursal = suyas.length ? suyas : ['__ninguna__'];
  }
  const pasa = memoria.filtro(sel);
  const sinKiosco = q.sinKiosco === '1';
  const sk = memoria.sinKiosco(sinKiosco);

  const sem = [U.sumarDias(hasta, -6), hasta], semAnt = [U.sumarDias(hasta, -13), U.sumarDias(hasta, -7)];
  const ma = [D.correr(desde, 1), D.correr(hasta, 1)], mmaa = [D.correr(desde, 12), D.correr(hasta, 12)];
  const por = ([a, b]) => memoria.porSucursal(a, b, pasa, sk);
  const act = por([desde, hasta]), pSem = por(sem), pSemAnt = por(semAnt), pMa = por(ma), pMmaa = por(mmaa);

  const R = v => D.redondear(v);
  const div = (a, b, d) => (b ? D.redondear(a / b, d) : null);
  const de = (mapa, id) => (mapa && mapa.get(id)) || null;
  const vr = (k, a, b) => D.variacion(a ? a[k] : null, b ? b[k] : null);
  const tiendas = [];
  const total = { unidades: 0, venta: 0, tickets: 0 };
  for (const [id, x] of act) {
    if (!x.unidades && !x.venta) continue;
    const i = info.get(id) || {}, n = nombres.get(id);
    const s = de(pSem, id), sa = de(pSemAnt, id), a1 = de(pMa, id), a12 = de(pMmaa, id);
    const variaciones = k => ({ week: vr(k, s, sa), ma: vr(k, x, a1), mmaa: vr(k, x, a12), meta1: null });
    tiendas.push({
      id,
      nombre: (n && String(n.nombre || '').trim()) || i.nombre || id,
      zonal: z ? ventas.zonalDe(z, id) : null,
      cluster: i.cluster || null,
      unidades: R(x.unidades),
      venta: R(x.venta),
      tickets: x.tickets,
      ticketProm: div(x.venta, x.tickets),
      pesosPorUnidad: div(x.venta, x.unidades),
      unidadesPorTicket: div(x.unidades, x.tickets),
      var: { unidades: variaciones('unidades'), venta: variaciones('venta') }
    });
    total.unidades += x.unidades; total.venta += x.venta; total.tickets += x.tickets;
  }
  tiendas.sort((a, b) => b.venta - a.venta);

  // Clases (Catman): rango, semana, semana anterior y mes anterior.
  let clases = [], clasesAviso = null;
  const r = udn.resumen();
  const x = r.lista ? udn.porClase([[desde, hasta], sem, semAnt, ma], sel) : null;
  if (!r.lista) clasesAviso = `Las clases se están cargando por primera vez${r.progreso ? ` (va por ${r.progreso})` : ''}. Probá de nuevo en unos minutos.`;
  else if (!x) clasesAviso = `Las clases tienen los últimos 24 meses (desde ${String(r.desde).slice(0, 7)}): elegí un rango más reciente.`;
  else {
    x.clases.forEach((par, c) => {
      if (!x.u[0][c] && !x.v[0][c]) return;
      const [linea, nombre] = par.split('|');
      const v = k => ({ week: D.variacion(x[k][1][c], x[k][2][c]), ma: D.variacion(x[k][0][c], x[k][3][c]) });
      clases.push({ linea, nombre, unidades: R(x.u[0][c]), venta: R(x.v[0][c]), var: { unidades: v('u'), venta: v('v') } });
    });
    clases.sort((a, b) => b.venta - a.venta);
  }

  return {
    desde, hasta, cluster, sinKiosco, tiendas, clases, clasesAviso,
    total: { unidades: R(total.unidades), venta: R(total.venta), tickets: total.tickets }
  };
}

module.exports = { benchmark };
