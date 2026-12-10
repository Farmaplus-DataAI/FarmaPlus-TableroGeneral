// Cuadre de la memoria de productos contra la memoria de totales (10/12/2026). NO va al DW: lee las
// dos copias en disco (datos/) y compara, mes por mes, unidades y venta sin filtros. Tienen que dar
// igual: salen de la misma venta (base() de fuentes.js) con las mismas exclusiones.
//   Uso en el servidor:  docker compose exec tablero-general node diag/cuadre-productos.js
// Imprime solo diferencias en % (ningun importe).
const memoria = require('../src/memoria');
const mp = require('../src/memoria-prod');
const { util: U } = require('../src/ventas');

memoria.cargarDeDisco();
mp.cargarDeDisco();
const a = memoria.resumen(), b = mp.resumen();
if (!a.lista || !b.lista) { console.error('FALLO: falta la copia en disco de alguna memoria'); process.exit(1); }
const desde = [a.desde, b.desde].sort()[1], hasta = [a.hasta, b.hasta].sort()[0];
console.log(`\nComparando ${desde} a ${hasta} (sin filtros, unidades con kiosco)`);
const todo = () => true;
let malos = 0;
const pct = (x, y) => (y ? ((x / y - 1) * 100).toFixed(4) + ' %' : '-');
for (let m = desde.slice(0, 8) + '01'; m <= hasta; m = U.sumarMeses(m, 1)) {
  const d0 = m < desde ? desde : m, d1 = U.finDeMes(m) < hasta ? U.finDeMes(m) : hasta;
  const t = memoria.total(d0, d1, todo, null);
  const x = mp.porProducto([[d0, d1]], {});
  const u = x.u[0].reduce((s, v) => s + v, 0), v = x.v[0].reduce((s, w) => s + w, 0);
  const ok = Math.abs(u - t.unidades) < 1 && Math.abs(v - t.venta) <= Math.max(1, Math.abs(t.venta) * 1e-7);
  if (!ok) malos++;
  console.log(`  ${m.slice(0, 7)}: unidades ${pct(u, t.unidades)}, venta ${pct(v, t.venta)} ${ok ? 'OK' : '<-- DIFERENCIA'}`);
}
console.log(malos ? `\n${malos} meses con diferencias` : '\nTodo cuadra');
process.exit(malos ? 1 : 0);
