const ventas = require('./ventas');
const memoria = require('./memoria');
const dashboard = require('./dashboard');
const { util: D } = dashboard;
const U = ventas.util;

// Resumen para la tarjeta del FarmaPlus Data Hub (10/12/2026): GET /api/resumen.
// MISMA FORMA que el Tablero Gerencial, asi el hub lo usa sin cambios. Lo pide el servidor del hub
// (no el navegador: no hace falta CORS). Son los numeros de la vista por defecto del tablero (mes
// del ultimo dia cerrado, origen Plex, S/K prendido), sacados de la misma funcion que las tarjetas
// (/api/kpis): tienen que coincidir. Numeros sin formato, fechas ISO, null si falta.
//   - Se guarda 5 min. Sale de la memoria de totales: nunca va al DW. Corta a los 4,5 s.
//   - Si falla y hay un resumen anterior bueno, se devuelve ese (su "actualizado" dice de cuando
//     es); si no hay ninguno, 500 con { error }.
//   - meses: unidades de los 12 meses que terminan en el mes del resumen (del mas viejo al
//     actual), cada una con la del año anterior; el mes en curso, contra los mismos dias.
//   - cerrado / listo (para el mail diario del hub, como el Gerencial): cerrado = ultimo dia que
//     muestra el tablero; listo = la memoria ya tiene el ultimo dia cerrado del DW.

const VISTA = { origen: 'Plex', sinKiosco: '1' };   // la vista con la que abre el tablero
const RESUMEN_MS = 5 * 60 * 1000;
let guardado = null; // { t, datos }

// Hora de Argentina (UTC-3, sin horario de verano) en ISO: "2026-11-11T16:40:00-03:00".
const horaAR = d => new Date(new Date(d).getTime() - 3 * 3600e3).toISOString().slice(0, 19) + '-03:00';
const n = v => (v == null ? null : Math.round(v));

async function armar() {
  const k = await dashboard.kpis(VISTA);   // tira 503 «se esta cargando» si la memoria no esta
  const M = k.metricas, hasta = k.hasta;
  const pasa = memoria.filtro(await D.seleccion(VISTA, []));
  const sk = memoria.sinKiosco(true);

  const meses = [];
  const ultimo = hasta.slice(0, 8) + '01';
  for (let i = 11; i >= 0; i--) {
    const ini = U.sumarMeses(ultimo, -i), fin = i ? U.finDeMes(ini) : hasta;
    const act = memoria.total(ini, fin, pasa, sk);
    const ant = memoria.total(D.correr(ini, 12), D.correr(fin, 12), pasa, sk);
    meses.push({ mes: ini.slice(0, 7), unidades: n(act && act.unidades), unidadesAnt: n(ant && ant.unidades) });
  }

  const f = await D.sinEsperar(ventas.fechas(), null, 'Fechas');
  const mem = memoria.resumen();
  return {
    actualizado: mem.actualizada ? horaAR(mem.actualizada) : null,
    periodo: hasta.slice(0, 7),
    ventaMes: n(M.venta.valor),
    variacion: M.venta.var.mmaa,
    tickets: n(M.tickets.valor),
    ticketPromedio: n(M.promedio.valor),
    mesParcial: hasta < U.finDeMes(ultimo),
    meses,
    cerrado: hasta,
    listo: !!(f && f.cerrado && hasta === f.cerrado && mem.hasta >= f.cerrado)
  };
}

async function resumen(req, res) {
  if (guardado && Date.now() - guardado.t < RESUMEN_MS) return res.json(guardado.datos);
  let t;
  try {
    const datos = await Promise.race([
      armar(),
      new Promise((_, no) => { t = setTimeout(() => no(new Error('tardó más de 4,5 s')), 4500); })
    ]);
    guardado = { t: Date.now(), datos };
    res.json(datos);
  } catch (e) {
    console.error('Error en /api/resumen:', e.message);
    if (guardado) return res.json(guardado.datos);
    res.status(500).json({ error: 'No se pudo armar el resumen: ' + e.message });
  } finally { clearTimeout(t); }
}

module.exports = { resumen, armar };
