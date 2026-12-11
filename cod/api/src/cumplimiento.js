const ventas = require('./ventas');
const memoria = require('./memoria');
const udn = require('./memoria-udn');
const objetivos = require('./objetivos');
const { KIOSCO } = require('./fuentes');
const { util: D } = require('./dashboard');
const U = ventas.util;

// Cumplimiento (Objetivos x Tienda, 10/12/2026): GET /api/cumplimiento.
// Arbol zonal › tienda › unidad de negocio › clase agrupada, real contra Meta 1, 2 y 3 (unidades y
// pesos). Contrato: comentario del principio de dev/mock.js.
// - Real: memoria de unidad de negocio (24 meses), por farmacia y clase; cada clase del maestro va
//   a su clase agrupada de gold (objetivos.js: equivalencia y reglas de Suplementos y OTX).
// - Metas: archivo de objetivos (objetivos.js), sumando los dias del rango.
// - Antes de 2026 (y en 2026 las farmacias que no la tienen abierta) la meta es solo por farmacia:
//   la tienda compara todo su real contra esa meta; sus lineas y clases quedan sin meta («—»).
// - Un nodo compara SOLO lo que tiene meta (zonal y total suman las tiendas con meta).
// - S/K: saca las unidades de kiosco de los origenes de la regla; en esas farmacias Alimentos y
//   Bebidas queda sin meta de unidades.
// - Codigos viejos de farmacia (primer semestre de 2025): la venta se pasa al codigo nuevo, el
//   mismo mapa con el que el Excel trae las metas (dev/convertir-objetivos.py).
// - Farmacias: las que tienen venta en el rango con los filtros, mas las que tienen meta (si no hay
//   filtro de origen ni de canal: las metas no vienen por origen ni por canal). Las que no estan en
//   el maestro de farmacias y no vendieron (codigos del Excel que no existen) no se muestran.

const CODIGO_NUEVO = { 90000: '1715', 10000: '1716', 30000: '1717', 70000: '1718', 20000: '3864', 50000: '3862',
  60000: '3865', 80000: '3863', 140000: '3861', 100000: '3860' };
const nuevo = id => CODIGO_NUEVO[id] || String(id);
const MAX_DIAS = 730;
const NG = objetivos.GRUPOS.length, OTX = objetivos.G.get('J0112'), ETICOS = objetivos.G.get('J0101'), KIO = objetivos.G.get('J511');

function errorUsuario(texto, status) {
  const e = new Error(texto); e.status = status; e.paraUsuario = true; return e;
}

async function cumplimiento(q) {
  if (!memoria.lista()) throw D.cargando();
  const r = udn.resumen();
  if (!r.lista) throw errorUsuario(`Los datos de Cumplimiento se están cargando por primera vez${r.progreso ? ` (va por ${r.progreso})` : ''}. Probá de nuevo en unos minutos.`, 503);
  if (!objetivos.archivo()) throw errorUsuario('Todavía no están cargados los objetivos (el Excel del presupuesto). Avisale al equipo de datos.', 503);
  if (!objetivos.equivalenciaLista()) {
    objetivos.mantener();
    throw errorUsuario('Se está preparando la equivalencia de clases del presupuesto (tarda 1 o 2 minutos). Probá de nuevo en un rato.', 503);
  }

  let { tope, hasta } = await D.hastaValido(q);
  if (hasta > r.hasta) hasta = r.hasta;
  let desde = U.FECHA.test(q.desde || '') && q.desde <= hasta ? q.desde : hasta.slice(0, 8) + '01';
  if (U.diasEntre(desde, hasta) >= MAX_DIAS) desde = U.sumarDias(hasta, -(MAX_DIAS - 1));
  if (!udn.cubre(desde, hasta)) throw errorUsuario(`Cumplimiento tiene los últimos 24 meses (desde ${String(r.desde).slice(0, 7)}). Elegí una fecha más reciente.`, 400);

  const [nombres, z, info] = await Promise.all([
    D.sinEsperar(ventas.sucursales(), new Map(), 'Farmacias'),
    D.sinEsperar(ventas.zonales(), null, 'Zonales'),
    D.sinEsperar(ventas.infoFarmacias(), new Map(), 'Info farmacias')]);
  const ids = memoria.valores(U.sumarDias(tope, -89), tope).sucursal;
  const sel = await D.seleccion(q, ids);
  const sinKiosco = q.sinKiosco === '1';

  // Real por farmacia (codigo nuevo) y grupo. El rango se parte en OTX_DESDE (antes, OTX va a ETICOS).
  const real = new Map();
  const tramos = desde < objetivos.OTX_DESDE && hasta >= objetivos.OTX_DESDE
    ? [[desde, U.sumarDias(objetivos.OTX_DESDE, -1)], [objetivos.OTX_DESDE, hasta]] : [[desde, hasta]];
  for (const t of tramos) {
    const x = udn.porSucursalYClase(t, sel, sinKiosco);
    if (!x) throw errorUsuario('Cumplimiento todavía no tiene ese período. Probá de nuevo en unos minutos.', 503);
    const antesOtx = t[0] < objetivos.OTX_DESDE;
    const g = x.clases.map(par => { const i = objetivos.grupoDe(par); return antesOtx && i === OTX ? ETICOS : i; });
    const nc = x.clases.length;
    x.sucursales.forEach((suc, s) => {
      let f = null;
      for (let c = 0; c < nc; c++) {
        const u = x.u[s * nc + c], v = x.v[s * nc + c];
        if (!u && !v) continue;
        const id = nuevo(suc);
        if (!f) { f = real.get(id); if (!f) real.set(id, f = { u: new Float64Array(NG), v: new Float64Array(NG) }); }
        f.u[g[c]] += u; f.v[g[c]] += v;
      }
    });
  }

  // Metas del rango. Con filtro de origen o canal, solo las farmacias que vendieron.
  const m = objetivos.metas(desde, hasta);
  const soloConVenta = !!(sel.origen || sel.canal);
  const pasaSuc = id => !sel.sucursal || sel.sucursal.includes(id);
  const farms = new Set([...real.keys()].filter(pasaSuc));
  if (!soloConVenta) for (const id of m.keys()) if (pasaSuc(id) && (nombres.size === 0 || nombres.has(id))) farms.add(id);

  // Nodos (como el mock): _mu/_mv metas [m1, m2, m3] o null; _bu/_bv real que se compara.
  const R = v => D.redondear(v);
  const tres = (a, k) => { if (!a) return null; const x = [a[k], a[k + 2], a[k + 4]]; return x.every(Number.isNaN) ? null : x.map(y => (Number.isNaN(y) ? 0 : y)); };
  const nodo = ({ unidades, venta, mu, mv, bu, bv }) => ({
    unidades: R(unidades), venta: R(venta),
    obj: { unidades: mu ? R(mu[0]) : null, venta: mv ? R(mv[0]) : null },
    var: { unidades: mu ? mu.map(x => D.variacion(bu, x)) : [null, null, null], venta: mv ? mv.map(x => D.variacion(bv, x)) : [null, null, null] },
    _mu: mu, _mv: mv, _bu: bu, _bv: bv, _u: unidades, _v: venta
  });
  const sumar = (a, b) => (a ? (b ? a.map((x, i) => x + b[i]) : a) : b);
  function agregar(hijos, extra) {
    let u = 0, v = 0, bu = 0, bv = 0, mu = null, mv = null;
    for (const h of hijos) {
      u += h._u; v += h._v;
      if (h._mu) { mu = sumar(mu, h._mu); bu += h._bu; }
      if (h._mv) { mv = sumar(mv, h._mv); bv += h._bv; }
    }
    if (extra) { // tienda con meta solo por farmacia: todo su real contra todas sus metas
      if (extra.mu) { mu = sumar(mu, extra.mu); bu = u; }
      if (extra.mv) { mv = sumar(mv, extra.mv); bv = v; }
    }
    return nodo({ unidades: u, venta: v, mu, mv, bu, bv });
  }

  const lineas = [...new Set(objetivos.GRUPOS.map(g => g.linea))];
  const tiendas = [];
  for (const id of farms) {
    const re = real.get(id), me = m.get(id) || { g: [], total: null };
    const conKiosco = sinKiosco && KIOSCO.origenes.includes((info.get(id) || {}).origen);
    const hijos = lineas.map(L => {
      const cs = [];
      objetivos.GRUPOS.forEach((g, i) => {
        if (g.linea !== L) return;
        const u = re ? re.u[i] : 0, v = re ? re.v[i] : 0, a = me.g[i];
        if (!u && !v && !a) return;
        const mu = conKiosco && i === KIO ? null : tres(a, 0);
        cs.push(Object.assign(nodo({ unidades: u, venta: v, mu, mv: tres(a, 1), bu: u, bv: v }), { nombre: g.nombre, kiosco: !!g.kiosco }));
      });
      return cs.length ? Object.assign(agregar(cs), { nombre: L, hijos: cs }) : null;
    }).filter(Boolean);
    const extra = me.total ? { mu: tres(me.total, 0), mv: tres(me.total, 1) } : null;
    const n = nombres.get(id), i = info.get(id) || {};
    tiendas.push(Object.assign(agregar(hijos, extra), {
      id, nombre: (n && String(n.nombre || '').trim()) || i.nombre || id, cluster: i.cluster || null,
      zonal: z ? ventas.zonalDe(z, id) : ventas.SIN_ZONAL, hijos
    }));
  }

  const porZonal = new Map();
  for (const t of tiendas) (porZonal.get(t.zonal) || porZonal.set(t.zonal, []).get(t.zonal)).push(t);
  const zonales = [...porZonal].map(([nombre, ts]) => Object.assign(agregar(ts), { nombre, tiendas: ts.length, hijos: ts }));
  const total = Object.assign(agregar(zonales), { nombre: 'Total compañía', tiendas: tiendas.length });

  const limpiar = x => { for (const k of ['_mu', '_mv', '_bu', '_bv', '_u', '_v']) delete x[k]; delete x.zonal; (x.hijos || []).forEach(limpiar); return x; };
  zonales.forEach(limpiar); limpiar(total);
  const o = objetivos.resumen().archivo;
  return { desde, hasta, sinKiosco, total, zonales, objetivos: o && { archivo: o.archivo, generado: o.generado, hasta: o.hasta } };
}

module.exports = { cumplimiento };
