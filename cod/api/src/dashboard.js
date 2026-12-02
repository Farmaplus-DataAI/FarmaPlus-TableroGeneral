const ventas = require('./ventas');
const memoria = require('./memoria');
const U = ventas.util;

// Pantalla Dashboard (01/12/2026): /api/filtros y /api/kpis, desde la memoria de totales por dia.
// Contrato: comentario del principio de cod/api/dev/mock.js. Reglas: doc/01_Contrato_Datos.md.

// Error para el usuario mientras la memoria se arma la primera vez (status 503 en index.js).
function cargando() {
  const r = memoria.resumen();
  const e = new Error(`Los datos del tablero se están cargando por primera vez${r.progreso ? ` (va por ${r.progreso})` : ''}. Probá de nuevo en unos minutos.`);
  e.status = 503;
  e.paraUsuario = true;
  return e;
}

// Valores elegidos de un filtro: null = todos; varios separados por coma.
const elegidos = v => (v && v !== 'Todas' ? String(v).split(',').map(x => x.trim()).filter(Boolean) : null);

// Filtros del encabezado -> seleccion de la memoria. La zonal (responsable) se traduce a la
// lista de sus farmacias, como el Gerencial; si ademas hay sucursales elegidas, las de las dos.
async function seleccion(q, idsConVenta) {
  const sel = { origen: elegidos(q.origen), sucursal: elegidos(q.sucursal), canal: elegidos(q.canal) };
  const resp = elegidos(q.responsable);
  if (resp) {
    const z = await ventas.zonales();
    let ids = idsConVenta.filter(id => resp.includes(ventas.zonalDe(z, id)));
    if (sel.sucursal) ids = ids.filter(id => sel.sucursal.includes(id));
    sel.sucursal = ids.length ? ids : ['__ninguna__'];
  }
  return sel;
}

// ── GET /api/filtros ───────────────────────────────────────────────────────
// actualizado = ultimo dia cerrado; las listas salen de lo que tuvo venta en los ultimos 90 dias.
async function filtros() {
  if (!memoria.lista()) throw cargando();
  const { max, cerrado } = await ventas.fechas();
  const hasta = memoria.resumen().hasta < cerrado ? memoria.resumen().hasta : cerrado;
  const v = memoria.valores(U.sumarDias(hasta, -89), hasta);
  const orden = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true });
  const nombres = await ventas.sucursales();
  const sucursal = v.sucursal
    .map(id => ({ id, nombre: (nombres.get(id) && String(nombres.get(id).nombre || '').trim()) || id, tipo: ventas.tipoDe(nombres.get(id)) }))
    .sort((a, b) => orden(a.nombre, b.nombre));
  let responsable = [];
  try {
    const z = await ventas.zonales();
    const sin = t => /^sin /i.test(t);
    responsable = [...new Set(v.sucursal.map(id => ventas.zonalDe(z, id)))].sort((a, b) => sin(a) - sin(b) || orden(a, b));
  } catch (e) { console.error('Zonales:', e.message); }
  return {
    actualizado: hasta,
    ultimoDato: max,
    origen: v.origen.filter(Boolean).sort(orden),
    sucursal,
    canal: v.canal.filter(Boolean).sort(orden),
    responsable
  };
}

// ── GET /api/kpis ──────────────────────────────────────────────────────────
const MAX_DIAS = 730; // como mucho 2 años de dias (igual que el mock)
const redondear = (n, d = 2) => (n == null ? null : Number(Number(n).toFixed(d)));
// Variacion %: null si no hay periodo anterior o es 0 (el Power BI mostraba 0 %).
const variacion = (act, ant) => (act != null && ant ? redondear((act / ant - 1) * 100, 1) : null);
// Mismo dia n meses antes, como DATEADD: el ultimo dia de un mes va al ultimo dia del otro
// (asi un mes entero se compara contra el mes entero anterior).
const correr = (d, n) => (d === U.finDeMes(d) ? U.finDeMes(U.sumarMeses(d, -n)) : U.menosMeses(d, n));
// Semana como WEEKNUM de Excel / Power BI (la semana empieza el domingo).
const semana = s => {
  const d = U.aDate(s), ini = U.aDate(s.slice(0, 4) + '-01-01');
  return Math.floor(((d - ini) / 864e5 + ini.getUTCDay()) / 7) + 1;
};
const conPromedio = x => x && ({ ...x, promedio: x.tickets ? x.venta / x.tickets : null });

async function kpis(q) {
  if (!memoria.lista()) throw cargando();
  const { cerrado } = await ventas.fechas();
  const m = memoria.resumen();
  const tope = m.hasta < cerrado ? m.hasta : cerrado;
  let hasta = U.FECHA.test(q.hasta || '') && q.hasta <= tope ? q.hasta : tope;
  let desde = U.FECHA.test(q.desde || '') && q.desde <= hasta ? q.desde : hasta.slice(0, 8) + '01';
  if (U.diasEntre(desde, hasta) >= MAX_DIAS) desde = U.sumarDias(hasta, -(MAX_DIAS - 1));
  if (desde < m.desde) desde = m.desde;

  const ids = memoria.valores(U.sumarDias(tope, -89), tope).sucursal;
  const pasa = memoria.filtro(await seleccion(q, ids));
  // S/K: solo cambia las unidades, y solo de los origenes de la regla (Plex). Venta y tickets igual.
  const sinKiosco = q.sinKiosco === '1';
  const sk = memoria.sinKiosco(sinKiosco);
  const act = conPromedio(memoria.total(desde, hasta, pasa, sk));
  const aa = conPromedio(memoria.total(correr(desde, 12), correr(hasta, 12), pasa, sk));
  const ma = conPromedio(memoria.total(correr(desde, 1), correr(hasta, 1), pasa, sk));
  const ayer = conPromedio(memoria.delDia(hasta, pasa, sk));

  const metricas = {};
  for (const k of ['unidades', 'venta', 'tickets', 'promedio']) {
    metricas[k] = {
      valor: redondear(act[k]),
      ayer: redondear(ayer[k]),
      var: {
        mmaa: variacion(act[k], aa && aa[k]),
        ma: variacion(act[k], ma && ma[k]),
        meta1: null, // objetivos: todavia no (Excel de SharePoint)
        meta3: null
      }
    };
  }
  const diario = [];
  for (let d = desde; d <= hasta; d = U.sumarDias(d, 1)) {
    const x = memoria.delDia(d, pasa, sk);
    diario.push({ fecha: d, semana: semana(d), venta: redondear(x.venta), unidades: redondear(x.unidades), tickets: x.tickets });
  }
  return { desde, hasta, sinKiosco, metricas, diario };
}

// Ultimo dia que se puede mostrar y "hasta" pedido (o ese dia si no viene o se pasa).
async function hastaValido(q) {
  const { cerrado } = await ventas.fechas();
  const m = memoria.resumen();
  const tope = m.hasta < cerrado ? m.hasta : cerrado;
  return { tope, hasta: U.FECHA.test(q.hasta || '') && q.hasta <= tope ? q.hasta : tope };
}

module.exports = { filtros, kpis, util: { cargando, seleccion, correr, variacion, redondear, hastaValido, elegidos } };
