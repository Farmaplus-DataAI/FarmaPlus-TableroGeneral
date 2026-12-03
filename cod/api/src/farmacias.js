const ventas = require('./ventas');
const memoria = require('./memoria');
const { util: D } = require('./dashboard');
const U = ventas.util;

// Info farmacias (Benchmark, 03/12/2026): GET /api/farmacias.
// Una fila por farmacia con venta en el rango y los filtros del tablero: datos del maestro de
// farmacias (comercial.VW_Dim_Farmacia: zonal, cluster, tipo, origen, piloto) + unidades y venta del
// rango contra los mismos dias del año anterior. Todo sale de la memoria de totales y de las
// dimensiones guardadas: no espera al DW (si el maestro nunca se pudo leer, las columnas van vacias).
// sinKiosco=1: como en el Dashboard, saca el kiosco SOLO de las unidades (regla de origen).

async function farmacias(q) {
  if (!memoria.lista()) throw D.cargando();
  const { tope, hasta } = await D.hastaValido(q);
  const m = memoria.resumen();
  let desde = U.FECHA.test(q.desde || '') && q.desde <= hasta ? q.desde : hasta.slice(0, 8) + '01';
  if (U.diasEntre(desde, hasta) >= 730) desde = U.sumarDias(hasta, -729);
  if (desde < m.desde) desde = m.desde;

  const ids = memoria.valores(U.sumarDias(tope, -89), tope).sucursal;
  const pasa = memoria.filtro(await D.seleccion(q, ids));
  const sinKiosco = q.sinKiosco === '1';
  const sk = memoria.sinKiosco(sinKiosco);
  const act = memoria.porSucursal(desde, hasta, pasa, sk);
  const ant = memoria.porSucursal(D.correr(desde, 12), D.correr(hasta, 12), pasa, sk);

  const [nombres, z, info] = await Promise.all([
    D.sinEsperar(ventas.sucursales(), new Map(), 'Farmacias'),
    D.sinEsperar(ventas.zonales(), null, 'Zonales'),
    D.sinEsperar(ventas.infoFarmacias(), new Map(), 'Info farmacias')]);

  const filas = [];
  for (const [id, x] of act) {
    if (!x.unidades && !x.venta) continue;
    const i = info.get(id) || {}, n = nombres.get(id);
    const a = ant && ant.get(id);
    filas.push({
      id,
      nombre: (n && String(n.nombre || '').trim()) || i.nombre || id,
      zonal: z ? ventas.zonalDe(z, id) : null,
      cluster: i.cluster || null,
      tipo: i.tipo || ventas.tipoDe(n),
      origen: i.origen || null,
      piloto: i.piloto || null,
      unidades: D.redondear(x.unidades),
      venta: D.redondear(x.venta),
      var: { unidades: D.variacion(x.unidades, a && a.unidades), venta: D.variacion(x.venta, a && a.venta) }
    });
  }
  return { desde, hasta, sinKiosco, farmacias: filas };
}

module.exports = { farmacias };
