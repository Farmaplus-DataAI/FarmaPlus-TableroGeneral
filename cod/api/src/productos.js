const ventas = require('./ventas');
const memoria = require('./memoria');
const mp = require('./memoria-prod');
const { util: D } = require('./dashboard');
const U = ventas.util;

// Buscador de productos (Bench Tienda/Producto, 10/12/2026): GET /api/productos y GET /api/producto.
// Salen de la memoria de productos (memoria-prod.js, por dia): no esperan al DW. Mismos filtros que el
// Dashboard (origen, sucursal, canal, responsable) y el rango de fechas del tablero.
//   /api/productos?q=&por=laboratorio → los 20 mas vendidos (unidades) del rango que coinciden con q
//     (sin tildes ni mayusculas) en descripcion + laboratorio + clase, o solo en el laboratorio.
//   /api/producto?id= → el producto con su venta y sus tiendas, contra el mes anterior y el año
//     anterior (mismos dias, como el Dashboard); 404 si nunca vendio en la ventana de la memoria.
//     serie (10/12): curva por dia del rango contra el mismo dia del año anterior (el front la agrupa
//     por dia, semana o mes). tienda=<id> (opcional): la curva de esa farmacia sola (el resto no cambia).
// Unidades con kiosco: es un producto, no hay S/K.

function errorUsuario(texto, status) {
  const e = new Error(texto); e.status = status; e.paraUsuario = true; return e;
}

// Rango del tablero dentro de lo que tiene la memoria de productos.
async function rango(q) {
  if (!memoria.lista()) throw D.cargando();
  const r = mp.resumen();
  if (!r.lista) throw errorUsuario(`Los datos por producto se están cargando por primera vez${r.progreso ? ` (va por ${r.progreso})` : ''}. Probá de nuevo en unos minutos.`, 503);
  const v = await D.hastaValido(q);
  let hasta = v.hasta > r.hasta ? r.hasta : v.hasta;
  let desde = U.FECHA.test(q.desde || '') && q.desde <= hasta ? q.desde : hasta.slice(0, 8) + '01';
  if (hasta < r.desde) throw errorUsuario(`Los datos por producto tienen los últimos 24 meses (desde ${r.desde.slice(0, 7)}). Elegí una fecha más reciente.`, 400);
  if (desde < r.desde) desde = r.desde;
  const ids = memoria.valores(U.sumarDias(v.tope, -89), v.tope).sucursal;
  return { desde, hasta, sel: await D.seleccion(q, ids) };
}

// Totales por producto del rango y los filtros: se guardan los ultimos (mientras se escribe en el
// buscador cada letra es un pedido nuevo con el mismo rango).
const guardados = [];
function totales(desde, hasta, sel) {
  const clave = JSON.stringify([desde, hasta, sel, mp.resumen().actualizada]);
  const g = guardados.find(x => x.clave === clave);
  if (g) return g.x;
  const x = mp.porProducto([[desde, hasta]], sel);
  guardados.unshift({ clave, x });
  guardados.length = Math.min(guardados.length, 4);
  return x;
}

const sinTildes = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

async function productos(q) {
  const { desde, hasta, sel } = await rango(q);
  const x = totales(desde, hasta, sel);
  const t = sinTildes(q.q).trim();
  const porLab = q.por === 'laboratorio';
  const lista = [];
  const u = x.u[0];
  for (let c = 0; c < u.length; c++) {
    if (!u[c] && !x.v[0][c]) continue;
    const p = mp.producto(c);
    if (t && !sinTildes(porLab ? p.laboratorio : `${p.descripcion} ${p.laboratorio} ${p.clase}`).includes(t)) continue;
    lista.push({ id: p.id, descripcion: p.descripcion, laboratorio: p.laboratorio, clase: p.clase, unidades: D.redondear(u[c]) });
  }
  lista.sort((a, b) => b.unidades - a.unidades);
  return { desde, hasta, q: q.q || '', total: lista.length, productos: lista.slice(0, 20) };
}

async function producto(q) {
  const { desde, hasta, sel } = await rango(q);
  const c = mp.codigoDe(q.id);
  if (c === undefined || !q.id) throw errorUsuario('No se encontró el producto', 404);
  // Rango, mes anterior y año anterior (mismos dias); los que caen fuera de la memoria quedan sin dato.
  const periodos = [[desde, hasta], [D.correr(desde, 1), D.correr(hasta, 1)], [D.correr(desde, 12), D.correr(hasta, 12)]];
  const usar = periodos.map(([a, b]) => mp.cubre(a, b));
  const porSuc = new Map();   // codigo de farmacia -> [u, v] por periodo
  const dia = [new Map(), null, new Map()];   // curva (10/12): 'AAAA-MM-DD' -> [u, v], del rango y del año anterior
  const tot = periodos.map(() => [0, 0]);
  const orden = periodos.map((p, i) => i).filter(i => usar[i]);   // periodo recorrido -> periodo original
  mp.recorrer(orden.map(i => periodos[i]), { ...sel, producto: [q.id] }, (pi, b, i, mes) => {
    const p = orden[pi];
    let s = porSuc.get(b.suc[i]);
    if (!s) porSuc.set(b.suc[i], s = periodos.map(() => [0, 0]));
    s[p][0] += b.u[i]; s[p][1] += b.v[i];
    tot[p][0] += b.u[i]; tot[p][1] += b.v[i];
    if (dia[p] && (!q.tienda || mp.sucursalDe(b.suc[i]) === q.tienda)) {
      const f = `${mes}-${String(b.dia[i]).padStart(2, '0')}`;
      let x = dia[p].get(f);
      if (!x) dia[p].set(f, x = [0, 0]);
      x[0] += b.u[i]; x[1] += b.v[i];
    }
  });

  const [nombres, z, info] = await Promise.all([
    D.sinEsperar(ventas.sucursales(), new Map(), 'Farmacias'),
    D.sinEsperar(ventas.zonales(), null, 'Zonales'),
    D.sinEsperar(ventas.infoFarmacias(), new Map(), 'Info farmacias')]);
  const vr = (a, b, k) => (usar[k] ? D.variacion(a, b) : null);
  const tiendas = [];
  for (const [cs, s] of porSuc) {
    if (!s[0][0] && !s[0][1]) continue;
    const id = mp.sucursalDe(cs), n = nombres.get(id), i = info.get(id) || {};
    tiendas.push({
      id,
      nombre: (n && String(n.nombre || '').trim()) || i.nombre || id,
      zonal: z ? ventas.zonalDe(z, id) : null,
      cluster: i.cluster || null,
      unidades: D.redondear(s[0][0]),
      venta: D.redondear(s[0][1]),
      var: { ma: vr(s[0][0], s[1][0], 1), mmaa: vr(s[0][0], s[2][0], 2) }
    });
  }
  tiendas.sort((a, b) => b.unidades - a.unidades);
  // Curva por dia (10/12): cada dia del rango con el mismo dia del año anterior (null si cae fuera
  // de la memoria). El front la agrupa por dia, semana o mes.
  const serie = [];
  for (let f = desde; f <= hasta; f = U.sumarDias(f, 1)) {
    const a = dia[0].get(f) || [0, 0], fa = U.menosMeses(f, 12), b = usar[2] ? dia[2].get(fa) || [0, 0] : null;
    serie.push({ fecha: f, unidades: D.redondear(a[0]), venta: D.redondear(a[1]), unidadesAnt: b && D.redondear(b[0]), ventaAnt: b && D.redondear(b[1]) });
  }
  const p = mp.producto(c);
  return {
    desde, hasta,
    producto: { id: p.id, descripcion: p.descripcion, laboratorio: p.laboratorio, clase: p.clase, marca: p.marca, unidad: p.unidad,
      unidades: D.redondear(tot[0][0]), venta: D.redondear(tot[0][1]),
      var: { ma: vr(tot[0][0], tot[1][0], 1), mmaa: vr(tot[0][0], tot[2][0], 2) } },
    tiendas,
    tienda: q.tienda || null,
    serie
  };
}

// Productos (10/12): GET /api/variaciones → top 20 de caidas y de crecimiento en unidades contra los
// mismos dias del año anterior, y la variacion de cada farmacia. Todo de la memoria de productos (asi
// las tablas y las farmacias cuadran entre si). Los productos que no estan en el maestro se juntan en
// una fila «(sin descripción)», como en el Power BI. Sin S/K (son productos).
const guardadasVar = [];
async function variaciones(q) {
  const { desde, hasta, sel } = await rango(q);
  const ant = [D.correr(desde, 12), D.correr(hasta, 12)];
  if (!mp.cubre(ant[0], ant[1])) throw errorUsuario(`El año anterior de este rango (${ant[0].slice(0, 7)}) queda fuera de los 24 meses guardados por producto. Elegí una fecha más reciente.`, 400);
  const clave = JSON.stringify([desde, hasta, sel, mp.resumen().actualizada]);
  let g = guardadasVar.find(x => x.clave === clave);
  if (!g) {
    const x = mp.porProducto([[desde, hasta], ant], sel);
    const porSuc = new Map();   // codigo de farmacia -> [u, uAnt]
    mp.recorrer([[desde, hasta], ant], sel, (p, b, i) => {
      let s = porSuc.get(b.suc[i]);
      if (!s) porSuc.set(b.suc[i], s = [0, 0]);
      s[p] += b.u[i];
    });
    g = { clave, x, porSuc };
    guardadasVar.unshift(g);
    guardadasVar.length = Math.min(guardadasVar.length, 4);
  }
  const fila = (p, u, a) => ({ id: p ? p.id : null, descripcion: p ? p.descripcion : '', laboratorio: p ? p.laboratorio : '', clase: p ? p.clase : '',
    unidades: D.redondear(u), unidadesAnt: D.redondear(a), dif: D.redondear(u - a), var: D.variacion(u, a) });
  const filas = [];
  let sdU = 0, sdA = 0;
  const [u, a] = g.x.u;
  for (let c = 0; c < u.length; c++) {
    if (!u[c] && !a[c]) continue;
    const p = mp.producto(c);
    if (p.sinDescripcion) { sdU += u[c]; sdA += a[c]; continue; }
    filas.push(fila(p, u[c], a[c]));
  }
  if (sdU || sdA) filas.push(Object.assign(fila(null, sdU, sdA), { sinDescripcion: true }));

  const [nombres, z, info] = await Promise.all([
    D.sinEsperar(ventas.sucursales(), new Map(), 'Farmacias'),
    D.sinEsperar(ventas.zonales(), null, 'Zonales'),
    D.sinEsperar(ventas.infoFarmacias(), new Map(), 'Info farmacias')]);
  const tiendas = [];
  for (const [cs, s] of g.porSuc) {
    const id = mp.sucursalDe(cs), n = nombres.get(id), i = info.get(id) || {};
    tiendas.push({ id, nombre: (n && String(n.nombre || '').trim()) || i.nombre || id, zonal: z ? ventas.zonalDe(z, id) : null,
      unidades: D.redondear(s[0]), unidadesAnt: D.redondear(s[1]), dif: D.redondear(s[0] - s[1]), var: D.variacion(s[0], s[1]) });
  }
  tiendas.sort((x, y) => (x.var == null) - (y.var == null) || x.var - y.var);
  return { desde, hasta,
    caidas: filas.filter(f => f.dif < 0).sort((x, y) => x.dif - y.dif).slice(0, 20),
    crecimiento: filas.filter(f => f.dif > 0).sort((x, y) => y.dif - x.dif).slice(0, 20),
    tiendas };
}

// Laboratorio (10/12): GET /api/laboratorios → tops de caidas y de crecimiento por laboratorio (unidades
// del rango contra los mismos dias del año anterior) y la tabla de todos los laboratorios con venta en
// el rango: unidades, venta, var. contra el mes y el año anterior, var. de la venta contra el año
// anterior y la serie de unidades de los 12 meses que terminan en «hasta» (el ultimo, hasta la fecha).
// De la memoria de productos, agrupando por el laboratorio del maestro (sin maestro: «SIN LABORATORIO»).
const guardadosLab = [];
async function laboratorios(q) {
  const { desde, hasta, sel } = await rango(q);
  const ant = [D.correr(desde, 12), D.correr(hasta, 12)];
  if (!mp.cubre(ant[0], ant[1])) throw errorUsuario(`El año anterior de este rango (${ant[0].slice(0, 7)}) queda fuera de los 24 meses guardados por producto. Elegí una fecha más reciente.`, 400);
  const clave = JSON.stringify([desde, hasta, sel, mp.resumen().actualizada]);
  const g = guardadosLab.find(x => x.clave === clave);
  if (g) return g.r;

  // Periodos: 0 rango, 1 mes anterior, 2 año anterior, 3..14 los 12 meses.
  const meses = [];
  for (let i = 11; i >= 0; i--) {
    const ini = U.sumarMeses(hasta.slice(0, 8) + '01', -i), fin = U.finDeMes(ini);
    meses.push([ini, fin > hasta ? hasta : fin]);
  }
  const periodos = [[desde, hasta], [D.correr(desde, 1), D.correr(hasta, 1)], ant, ...meses];
  const usar = periodos.map(([a, b]) => mp.cubre(a, b));
  const orden = periodos.map((p, i) => i).filter(i => usar[i]);
  // Laboratorio de cada producto (por codigo de la memoria) -> indice de laboratorio; acumulados en
  // arreglos fijos (son ~36 M de renglones en pre).
  const labIdx = new Map(), labNom = [], np = mp.resumen().productos, labDe = new Uint16Array(np);
  for (let c = 0; c < np; c++) {
    const n = mp.producto(c).laboratorio;
    let k = labIdx.get(n);
    if (k === undefined) { labIdx.set(n, k = labNom.length); labNom.push(n); }
    labDe[c] = k;
  }
  const u = periodos.map(() => new Float64Array(labNom.length)), v = periodos.map(() => new Float64Array(labNom.length));
  mp.recorrer(orden.map(i => periodos[i]), sel, (pi, b, i) => {
    const p = orden[pi], k = labDe[b.prod[i]];
    u[p][k] += b.u[i];
    if (p < 3) v[p][k] += b.v[i];
  });
  const vr = (a, b, p) => (usar[p] ? D.variacion(a, b) : null);
  const labs = [], tops = [];
  for (let k = 0; k < labNom.length; k++) {
    const x = p => u[p][k], y = p => v[p][k];
    if (x(0) || x(2)) {
      tops.push({ nombre: labNom[k], unidades: D.redondear(x(0)), unidadesAnt: D.redondear(x(2)), dif: D.redondear(x(0) - x(2)), var: D.variacion(x(0), x(2)) });
    }
    if (!x(0) && !y(0)) continue;
    labs.push({ nombre: labNom[k], unidades: D.redondear(x(0)), venta: D.redondear(y(0)),
      var: { ma: vr(x(0), x(1), 1), mmaa: vr(x(0), x(2), 2), ventaMmaa: vr(y(0), y(2), 2) },
      serie: meses.map((m, j) => D.redondear(x(3 + j))) });
  }
  labs.sort((a, b) => b.unidades - a.unidades);
  const r = { desde, hasta, meses: meses.map(m => m[0].slice(0, 7)), laboratorios: labs,
    caidas: tops.filter(f => f.dif < 0).sort((a, b) => a.dif - b.dif).slice(0, 20),
    crecimiento: tops.filter(f => f.dif > 0).sort((a, b) => b.dif - a.dif).slice(0, 20) };
  guardadosLab.unshift({ clave, r });
  guardadosLab.length = Math.min(guardadosLab.length, 4);
  return r;
}

module.exports = { productos, producto, variaciones, laboratorios };
