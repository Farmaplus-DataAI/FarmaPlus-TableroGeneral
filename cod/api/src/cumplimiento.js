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
// - Mes por mes (21/12): para cada meta, la venta de un mes cuenta solo si ese mes la tienda (y la
//   clase) tiene esa meta. Antes un rango de varios meses sumaba toda la venta contra metas que solo
//   existian en algunos meses (Cordoba daba +13 a +18 % contra Meta 3 en ene-nov 2026).
// - Venta sin meta: fuera del %, pero en el real del nodo; total.sinMeta la informa (Meta 1).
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

  // Mes por mes: real por farmacia (codigo nuevo) y grupo, y para cada meta k la meta y el real de
  // los meses que la tienen. OTX_DESDE cae en dia 1, asi que cada mes queda de un solo lado.
  const R = v => D.redondear(v);
  // 21/12: una meta en 0 («-» en el Excel, ej. Meta 3 de Cordoba y Lider en feb-2026) cuenta igual
  // que una vacia; antes sumaba el real de esas tiendas contra una meta de 0.
  const tres = (a, k) => (a ? [a[k], a[k + 2], a[k + 4]].map(y => (Number.isNaN(y) || y === 0 ? null : y)) : [null, null, null]);
  const acu = () => ({ mu: [null, null, null], mv: [null, null, null], bu: [0, 0, 0], bv: [0, 0, 0] });
  const sumar = (A, mu, mv, u, v) => {
    for (let k = 0; k < 3; k++) {
      if (mu[k] != null) { A.mu[k] = (A.mu[k] || 0) + mu[k]; A.bu[k] += u; }
      if (mv[k] != null) { A.mv[k] = (A.mv[k] || 0) + mv[k]; A.bv[k] += v; }
    }
  };
  const soloConVenta = !!(sel.origen || sel.canal);
  const pasaSuc = id => !sel.sucursal || sel.sucursal.includes(id);
  const conKioscoDe = id => sinKiosco && KIOSCO.origenes.includes((info.get(id) || {}).origen);
  // farm -> { u, v (por grupo, todo el rango), g: [acu por grupo], t: acu de la tienda }
  const F = new Map();
  const farm = id => { let f = F.get(id); if (!f) F.set(id, f = { u: new Float64Array(NG), v: new Float64Array(NG), g: [], t: acu(), meta: false }); return f; };
  for (let a = desde; a <= hasta; a = U.sumarMeses(a, 1)) {
    const b = [U.finDeMes(a), hasta].sort()[0];
    const x = udn.porSucursalYClase([a, b], sel, sinKiosco);
    if (!x) throw errorUsuario('Cumplimiento todavía no tiene ese período. Probá de nuevo en unos minutos.', 503);
    const antesOtx = a < objetivos.OTX_DESDE;
    const gr = x.clases.map(par => { const i = objetivos.grupoDe(par); return antesOtx && i === OTX ? ETICOS : i; });
    const nc = x.clases.length;
    const ru = new Map(); // real del mes: farm -> { u, v } por grupo
    x.sucursales.forEach((suc, si) => {
      let r = null;
      for (let c = 0; c < nc; c++) {
        const u = x.u[si * nc + c], v = x.v[si * nc + c];
        if (!u && !v) continue;
        const id = nuevo(suc);
        if (!r) { r = ru.get(id); if (!r) ru.set(id, r = { u: new Float64Array(NG), v: new Float64Array(NG) }); }
        r.u[gr[c]] += u; r.v[gr[c]] += v;
      }
    });
    const m = objetivos.metas(a, b);
    const ids = new Set([...ru.keys()].filter(pasaSuc));
    if (!soloConVenta) for (const id of m.keys()) if (pasaSuc(id) && (nombres.size === 0 || nombres.has(id))) ids.add(id);
    for (const id of ids) {
      const r = ru.get(id), me = m.get(id), f = farm(id), kio = conKioscoDe(id);
      let tu = 0, tv = 0;
      const tb = [[0, 0], [0, 0], [0, 0]]; // real del mes con meta de clase k (u, v), para la tienda
      for (let i = 0; i < NG; i++) {
        const u = r ? r.u[i] : 0, v = r ? r.v[i] : 0, gm = me && me.g[i];
        tu += u; tv += v; f.u[i] += u; f.v[i] += v;
        if (!gm) continue;
        f.meta = true;
        const mu = kio && i === KIO ? [null, null, null] : tres(gm, 0), mv = tres(gm, 1);
        sumar(f.g[i] || (f.g[i] = acu()), mu, mv, u, v);
        for (let k = 0; k < 3; k++) { if (mu[k] != null) tb[k][0] += u; if (mv[k] != null) tb[k][1] += v; }
      }
      // Tienda: sus metas de clase y, si tiene meta solo por farmacia ese mes, todo su real contra ella.
      const mtu = me && me.total ? tres(me.total, 0) : [null, null, null], mtv = me && me.total ? tres(me.total, 1) : [null, null, null];
      if (me && me.total) f.meta = true;
      const gU = [0, 1, 2].map(k => { let s = null; for (let i = 0; i < NG; i++) { const A = me && me.g[i] && !(kio && i === KIO) ? tres(me.g[i], 0)[k] : null; if (A != null) s = (s || 0) + A; } return s; });
      const gV = [0, 1, 2].map(k => { let s = null; for (let i = 0; i < NG; i++) { const A = me && me.g[i] ? tres(me.g[i], 1)[k] : null; if (A != null) s = (s || 0) + A; } return s; });
      for (let k = 0; k < 3; k++) {
        if (gU[k] != null || mtu[k] != null) { f.t.mu[k] = (f.t.mu[k] || 0) + (gU[k] || 0) + (mtu[k] || 0); f.t.bu[k] += mtu[k] != null ? tu : tb[k][0]; }
        if (gV[k] != null || mtv[k] != null) { f.t.mv[k] = (f.t.mv[k] || 0) + (gV[k] || 0) + (mtv[k] || 0); f.t.bv[k] += mtv[k] != null ? tv : tb[k][1]; }
      }
    }
  }

  // Nodos: _mu/_mv = [m1, m2, m3] (numero o null) y _bu/_bv = el real que se compara contra CADA meta
  // (11/12: cada meta compara solo lo que la tiene; antes una que faltaba contaba como 0).
  const nodo = ({ unidades, venta, mu, mv, bu, bv }) => ({
    unidades: R(unidades), venta: R(venta),
    obj: { unidades: mu[0] == null ? null : R(mu[0]), venta: mv[0] == null ? null : R(mv[0]) },
    var: { unidades: mu.map((x, k) => (x == null ? null : D.variacion(bu[k], x))), venta: mv.map((x, k) => (x == null ? null : D.variacion(bv[k], x))) },
    _mu: mu, _mv: mv, _bu: bu, _bv: bv, _u: unidades, _v: venta
  });
  function agregar(hijos) {
    let u = 0, v = 0;
    const A = acu();
    for (const h of hijos) {
      u += h._u; v += h._v;
      for (let k = 0; k < 3; k++) {
        if (h._mu[k] != null) { A.mu[k] = (A.mu[k] || 0) + h._mu[k]; A.bu[k] += h._bu[k]; }
        if (h._mv[k] != null) { A.mv[k] = (A.mv[k] || 0) + h._mv[k]; A.bv[k] += h._bv[k]; }
      }
    }
    return nodo({ unidades: u, venta: v, ...A });
  }

  const lineas = [...new Set(objetivos.GRUPOS.map(g => g.linea))];
  const tiendas = [];
  for (const [id, f] of F) {
    const hijos = lineas.map(L => {
      const cs = [];
      objetivos.GRUPOS.forEach((g, i) => {
        if (g.linea !== L) return;
        const u = f.u[i], v = f.v[i], A = f.g[i];
        if (!u && !v && !A) return;
        cs.push(Object.assign(nodo({ unidades: u, venta: v, ...(A || acu()) }), { nombre: g.nombre, kiosco: !!g.kiosco }));
      });
      return cs.length ? Object.assign(agregar(cs), { nombre: L, hijos: cs }) : null;
    }).filter(Boolean);
    let u = 0, v = 0;
    for (let i = 0; i < NG; i++) { u += f.u[i]; v += f.v[i]; }
    const n = nombres.get(id), i = info.get(id) || {};
    tiendas.push(Object.assign(nodo({ unidades: u, venta: v, ...f.t }), {
      id, nombre: (n && String(n.nombre || '').trim()) || i.nombre || id, cluster: i.cluster || null,
      zonal: z ? ventas.zonalDe(z, id) : ventas.SIN_ZONAL, hijos
    }));
  }

  const porZonal = new Map();
  for (const t of tiendas) (porZonal.get(t.zonal) || porZonal.set(t.zonal, []).get(t.zonal)).push(t);
  const zonales = [...porZonal].map(([nombre, ts]) => Object.assign(agregar(ts), { nombre, tiendas: ts.length, hijos: ts }));
  const total = Object.assign(agregar(zonales), { nombre: 'Total compañía', tiendas: tiendas.length });
  // Venta sin Meta 1: queda en el real pero fuera del % (como el Gerencial, 03/12).
  total.sinMeta = {
    unidades: R(total._u - total._bu[0]), venta: R(total._v - total._bv[0]),
    tiendas: tiendas.filter(t => t._mv[0] == null && t._v).map(t => ({ id: t.id, nombre: t.nombre, venta: R(t._v) }))
  };

  const limpiar = x => { for (const k of ['_mu', '_mv', '_bu', '_bv', '_u', '_v']) delete x[k]; delete x.zonal; (x.hijos || []).forEach(limpiar); return x; };
  zonales.forEach(limpiar); limpiar(total);
  const o = objetivos.resumen().archivo;
  return { desde, hasta, sinKiosco, total, zonales, objetivos: o && { archivo: o.archivo, generado: o.generado, hasta: o.hasta } };
}

module.exports = { cumplimiento };
