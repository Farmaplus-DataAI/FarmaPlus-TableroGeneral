const memoria = require('./memoria');
const udn = require('./memoria-udn');
const { util: D } = require('./dashboard');
const { util: U } = require('./ventas');

// Categorias (MDM + Categorias, 07/12/2026): GET /api/categorias.
// Unidad de negocio › clase, venta y unidades de los 12 meses que terminan en «hasta» (el ultimo
// mes, hasta esa fecha), con el total de los 12 meses y su variacion contra los mismos 12 meses del
// año anterior. Incluye «NO CATEGORIZADO» (productos que no estan en el maestro), como el Power BI.
// Sale de la memoria de unidad de negocio (memoria-udn.js): no espera al DW. Mismos filtros que el
// Dashboard (origen, sucursal, canal, responsable). Sin S/K: Alimentos y Bebidas es su propia fila.

function errorUsuario(texto, status) {
  const e = new Error(texto); e.status = status; e.paraUsuario = true; return e;
}

async function categorias(q) {
  if (!memoria.lista()) throw D.cargando();
  const r = udn.resumen();
  if (!r.lista) {
    throw errorUsuario(`Los datos de Categorías se están cargando por primera vez${r.progreso ? ` (va por ${r.progreso})` : ''}. Probá de nuevo en unos minutos.`, 503);
  }
  let { tope, hasta } = await D.hastaValido(q);
  if (hasta > r.hasta) hasta = r.hasta;

  // Los 12 meses: del 1° del mes 11 meses antes hasta «hasta».
  const desde = U.sumarMeses(hasta.slice(0, 8) + '01', -11);
  const periodos = [];
  for (let m = desde; m <= hasta; m = U.sumarMeses(m, 1)) periodos.push([m, U.finDeMes(m) < hasta ? U.finDeMes(m) : hasta]);
  const ant = [D.correr(desde, 12), D.correr(hasta, 12)];
  if (!udn.cubre(ant[0], hasta)) {
    throw errorUsuario(`Categorías tiene los últimos 24 meses (desde ${r.desde.slice(0, 7)}). Elegí una fecha más reciente.`, 400);
  }

  const ids = memoria.valores(U.sumarDias(tope, -89), tope).sucursal;
  const sel = await D.seleccion(q, ids);
  const x = udn.porClase([...periodos, ant], sel);
  if (!x) throw errorUsuario('Categorías todavía no tiene ese período. Probá de nuevo en unos minutos.', 503);
  const N = periodos.length, R = v => D.redondear(v);

  // Arbol unidad de negocio › clase.
  const nuevo = nombre => ({ nombre, unidades: new Array(N).fill(0), venta: new Array(N).fill(0), ant: { unidades: 0, venta: 0 } });
  const lineas = new Map();
  x.clases.forEach((par, c) => {
    const tiene = x.u.some(a => a[c]) || x.v.some(a => a[c]);
    if (!tiene) return;
    const [udnNombre, clase] = par.split('|');
    let L = lineas.get(udnNombre);
    if (!L) lineas.set(udnNombre, L = Object.assign(nuevo(udnNombre), { hijos: new Map() }));
    let h = L.hijos.get(clase);
    if (!h) L.hijos.set(clase, h = nuevo(clase));
    for (let p = 0; p < N; p++) {
      h.unidades[p] += x.u[p][c]; h.venta[p] += x.v[p][c];
      L.unidades[p] += x.u[p][c]; L.venta[p] += x.v[p][c];
    }
    h.ant.unidades += x.u[N][c]; h.ant.venta += x.v[N][c];
    L.ant.unidades += x.u[N][c]; L.ant.venta += x.v[N][c];
  });

  const total = nuevo('Total');
  const salida = n => {
    const tot = { unidades: n.unidades.reduce((a, b) => a + b, 0), venta: n.venta.reduce((a, b) => a + b, 0) };
    return {
      nombre: n.nombre,
      unidades: n.unidades.map(R), venta: n.venta.map(R),
      tot: { unidades: R(tot.unidades), venta: R(tot.venta) },
      var: { unidades: D.variacion(tot.unidades, n.ant.unidades), venta: D.variacion(tot.venta, n.ant.venta) }
    };
  };
  const porVenta = (a, b) => b.tot.venta - a.tot.venta;
  const filas = [...lineas.values()].map(L => {
    for (let p = 0; p < N; p++) { total.unidades[p] += L.unidades[p]; total.venta[p] += L.venta[p]; }
    total.ant.unidades += L.ant.unidades; total.ant.venta += L.ant.venta;
    return Object.assign(salida(L), { hijos: [...L.hijos.values()].map(salida).sort(porVenta) });
  }).sort((a, b) => (a.nombre === udn.SIN_UDN) - (b.nombre === udn.SIN_UDN) || porVenta(a, b));

  return { desde, hasta, meses: periodos.map(([a]) => a.slice(0, 7)), filas, total: salida(total) };
}

module.exports = { categorias };
