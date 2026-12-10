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

module.exports = { productos, producto };
