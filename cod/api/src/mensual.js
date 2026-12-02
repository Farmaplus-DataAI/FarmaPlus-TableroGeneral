const memoria = require('./memoria');
const recetas = require('./recetas');
const { RECETAS } = require('./fuentes');
const { util: D } = require('./dashboard');
const { util: U } = require('./ventas');

// Pantalla Mes a mes (Resumen KPI del Power BI), 02/12/2026: GET /api/mensual.
// Los meses del año de "hasta" (enero hasta el mes de "hasta"), cada uno contra el mismo mes del año
// anterior. El mes en curso va hasta "hasta" y se compara contra los mismos dias del año anterior.
// YTD = enero hasta "hasta" contra lo mismo del año anterior. "desde" no se usa: la pantalla es anual.
//   venta y tickets   memoria de venta (no cambian con S/K)
//   unidadesSK        memoria de venta con la regla de origen del S/K (Plex sin kiosco)
//   recetas           recetas.js (DW.TH_Recetas: solo Plex, desde 2025)
// Cada serie: { valor, ant, var }; null donde no hay dato (ej. recetas antes de 2025, u origen sin Plex).

async function mensual(q) {
  if (!memoria.lista()) throw D.cargando();
  const { tope, hasta } = await D.hastaValido(q);
  const ids = memoria.valores(U.sumarDias(tope, -89), tope).sucursal;
  const sel = await D.seleccion(q, ids);
  const pasa = memoria.filtro(sel);
  const sk = memoria.sinKiosco(true);
  // Recetas solo tiene Plex: si el filtro de origen no lo incluye, no hay recetas para mostrar.
  const conRecetas = !sel.origen || sel.origen.some(o => RECETAS.origenes.includes(o));
  const sucRecetas = sel.sucursal; // null = todas (la zonal ya viene traducida a farmacias)

  const medir = (a, b) => {
    const v = memoria.total(a, b, pasa, sk);
    return {
      venta: v && v.venta, unidadesSK: v && v.unidades, tickets: v && v.tickets,
      recetas: conRecetas ? recetas.total(a, b, sucRecetas) : null
    };
  };
  const CLAVES = ['venta', 'unidadesSK', 'tickets', 'recetas'];
  const serie = (act, ant) => ({ valor: D.redondear(act), ant: D.redondear(ant), var: D.variacion(act, ant) });

  const anio = Number(hasta.slice(0, 4));
  const meses = [];
  const suma = { act: {}, ant: {} };
  for (let m = `${anio}-01-01`; m <= hasta; m = U.sumarMeses(m, 1)) {
    const fin = U.finDeMes(m) < hasta ? U.finDeMes(m) : hasta;
    const act = medir(m, fin), ant = medir(D.correr(m, 12), D.correr(fin, 12));
    const fila = { mes: m.slice(0, 7) };
    for (const k of CLAVES) {
      fila[k] = serie(act[k], ant[k]);
      // YTD: solo suma si los dos años tienen dato en ese mes (si no, compararia meses distintos).
      if (act[k] != null && ant[k] != null) {
        suma.act[k] = (suma.act[k] || 0) + act[k];
        suma.ant[k] = (suma.ant[k] || 0) + ant[k];
      }
    }
    meses.push(fila);
  }
  const ytd = {};
  for (const k of CLAVES) ytd[k] = D.variacion(suma.act[k], suma.ant[k]);
  return { anio, hasta, meses, ytd };
}

module.exports = { mensual };
