/* =====================================================================
   Servidor de prueba (mock) del Tablero General — SIN DW, datos inventados.
   Sirve el front (public/) y responde /api/* con la MISMA FORMA que la API real.
   Sin dependencias: solo Node.

   Uso:   node cod/api/dev/mock.js [carpeta-public] [puerto]
          node cod/api/dev/mock.js cod/api/public 3999

   Variables para probar estados del front:
     MOCK_DEMORA=800        ms de espera en cada respuesta (ver esqueletos)
     MOCK_ENTORNO=pre       muestra el cartel PREPRODUCCIÓN
     MOCK_ACTUALIZANDO=1    /api/estado informa "actualizando"
     MOCK_SIN_CONEXION=1    /api/estado informa "sin_conexion"
     MOCK_FALLA=1           /api/kpis responde 503 (como cuando el DW no responde)

   Contrato (resumen) — mismas formas y nombres que el Tablero Gerencial:
     GET /api/estado    → { estado: 'conectado'|'actualizando'|'sin_conexion', entorno: 'prod'|'pre',
                            datosDe, ultimoOk, ultimoFallo }          (no toca la base)
                          el mock agrega mock:true para que el pie lo avise
     GET /api/filtros   → { actualizado, ultimoDato, origen[], sucursal[{id,nombre,tipo}], canal[], responsable[] }
                          actualizado = último día cerrado (el front arma el rango por defecto:
                          del 1° de ese mes hasta ese día). Listas de textos; "" = todas.
     GET /api/kpis?desde=AAAA-MM-DD&hasta=AAAA-MM-DD&origen=&sucursal=&canal=&responsable=&sinKiosco=1
                        sinKiosco=1: saca Alimentos y Bebidas SOLO de las unidades, con la regla de origen
                        (Plex sin kiosco, Líder y Bauza con kiosco). La respuesta trae sinKiosco: true|false.
                        origen y sucursal aceptan varios valores separados por coma (ej. sucursal=101,105)
                        → { desde, hasta, metricas:{ unidades, venta, tickets, promedio }, diario[] }
         El rango desde–hasta filtra TODO el tablero (KPIs, matriz y evolutivo), igual que en
         Power BI (confirmado con el usuario el 18/11/2026).
         cada métrica: { valor, ayer, var:{ mmaa, ma, meta1, meta3 } }   (null = no aplica / sin dato anterior)
                       ayer = el último día del rango. «Históricas» (mmaaHist) se sacó el 01/12.
         diario:       { fecha, semana, venta, unidades, tickets }   (semana = WEEKNUM, empieza el domingo)
         API real (01/12): sale de la memoria de totales por día (src/memoria.js); MMAA y MA corren el
         rango 12 y 1 meses (un mes entero contra el mes entero); hasta 730 días; metas en null.
     Errores: { error: 'texto para el usuario' } con 500 / 503, igual que el Gerencial.

     GET /api/cumplimiento?<mismos filtros que /api/kpis>&sinKiosco=1
                        → { desde, hasta, sinKiosco, total, zonales[] }   (página Objetivos x Tienda)
         Árbol: zonal › tienda › línea (unidad de negocio) › clase, en `hijos`. Cada nodo:
           { nombre, unidades, venta, obj:{ unidades, venta } (Meta 1),
             var:{ unidades:[m1,m2,m3], venta:[m1,m2,m3] } }       var% contra Meta 1, 2 y 3; null = sin meta
           zonal: + tiendas (cantidad) · tienda: + id, cluster · clase: + kiosco (true si sale con S/K)
         La variación de un nodo compara SOLO lo que tiene meta (ej. Alimentos y Bebidas no tiene meta
         en unidades). sinKiosco=1 saca Alimentos y Bebidas SOLO de las unidades (01/12). responsable = zonal.
         Meta 1 = Ppto, Meta 2 = Meta 2, Meta 3 = Acel 1 (Excel de objetivos en SharePoint).
         API real (10/12): src/cumplimiento.js. Real de la memoria de unidad de negocio (24 meses); metas del
         archivo datos/objetivos.json.gz (dev/convertir-objetivos.py). Las clases son las agrupadas de gold
         (J0101 ETICOS... J611 VARIOS; J01033 dentro de J0104; OTX en ETICOS hasta oct 2026). Sin meta por
         clase (antes de 2026 y algunas farmacias) la tienda compara todo su real contra su meta y sus lineas
         quedan en null. + objetivos{ archivo, generado, hasta }. 400 antes de los 24 meses; 503 sin archivo.
         21/12: mes por mes (cada meta compara la venta solo de los meses que la tienen; una meta en 0 = sin
         meta) y total.sinMeta{ unidades, venta, tiendas[{ id, nombre, venta }] } = real sin Meta 1 (fuera del %).

     Resto de las pantallas (prototipos 24/11; todas aceptan los mismos filtros que /api/kpis):
     GET /api/mensual       → { anio, hasta, meses[{ mes:'AAAA-MM', venta, unidadesSK, tickets, recetas }], ytd{ venta, unidadesSK, tickets, recetas } }
                              cada serie: { valor, ant, var }   (mes en curso: contra los mismos días del año anterior)   [Resumen KPI]
                              ytd = solo var% por serie. API real (02/12): unidadesSK con la regla de origen; recetas
                              de DW.TH_Recetas (solo Plex, desde 2025; null si el origen no incluye Plex)
     GET /api/benchmark&cluster=A → { tiendas[{ id, nombre, zonal, cluster, unidades, venta, tickets, ticketProm,
                              pesosPorUnidad, unidadesPorTicket, var:{ unidades|venta:{ week, ma, mmaa, meta1 } } }],
                              clases[{ linea, nombre, unidades, venta, var:{ unidades|venta:{ week, ma } } }], total }   [Bench Tiendas + Catman]
                              API real (09/12): tiendas de la memoria de totales, clases de la memoria de unidad de
                              negocio; week = 7 dias hasta «hasta» contra los 7 anteriores; meta1 null; clasesAviso
                              (texto) con clases [] mientras esa memoria se arma; cluster del maestro de farmacias.
     GET /api/productos&q=&por=laboratorio (opcional: busca solo en el laboratorio) →{ q, total, productos[{ id, descripcion, laboratorio, clase, unidades }] }   (top 20 por unidades)
     GET /api/producto&id=  → { producto{ id, descripcion, laboratorio, clase, unidades, venta, var:{ ma, mmaa } },
                              tiendas[{ id, nombre, zonal, cluster, unidades, var:{ ma, mmaa } }] }   (404 si no existe)  [Bench Tienda/Producto]
                              API real (10/12): desde la memoria de productos (src/memoria-prod.js, por dia, 24 meses);
                              rango y filtros del tablero; var = mismos dias del mes y del año anterior (null fuera de la
                              memoria); producto + marca, unidad; tienda + venta; sin descripcion «(sin descripción)», sin
                              laboratorio «SIN LABORATORIO»; 503 mientras se arma, 400 antes de los 24 meses.
                              + serie[{ fecha, unidades, venta, unidadesAnt, ventaAnt }] (10/12): un renglon por dia del
                              rango, contra el mismo dia del año anterior (null fuera de la memoria); el front agrupa por
                              dia, semana o mes. tienda=<id>: la curva de esa farmacia sola (lo demas igual).
     GET /api/farmacias&sinKiosco=1 → { desde, hasta, sinKiosco, farmacias[{ id, nombre, zonal, cluster, tipo, origen, piloto,
                              unidades, venta, var:{ unidades, venta } }] }   (02/12; var% contra el año anterior)   [Info Farmacias]
                              API real (03/12): solo farmacias con venta en el rango; datos de comercial.VW_Dim_Farmacia
                              (null = el maestro no lo tiene: tipo "Historica" sin tilde, piloto "No Piloto" o null) + memoria
                              de venta. sinKiosco=1 como en /api/kpis (solo unidades, regla de origen).
     GET /api/variaciones   →{ caidas[20], crecimiento[20], tiendas[{ id, nombre, zonal, unidades, unidadesAnt, var, dif }] }
                              cada producto: { id, descripcion, laboratorio, clase, unidades, unidadesAnt, dif, var, sinDescripcion? }   [Producto]
                              API real (10/12): memoria de productos; unidades del rango contra los mismos dias del año
                              anterior (sin S/K); los productos sin maestro juntos en una fila sinDescripcion (id null);
                              tiendas ordenadas de la que mas cae a la que mas crece (var null al final); 400 si el año
                              anterior queda fuera de los 24 meses.
     GET /api/laboratorios  → { meses[12], laboratorios[{ nombre, unidades, venta, var:{ ma, mmaa, ventaMmaa }, serie[12] }],
                              caidas[20], crecimiento[20] }   cada top: { nombre, unidades, unidadesAnt, dif, var } (02/12)   [Laboratorio]
                              API real (10/12): memoria de productos agrupada por el laboratorio del maestro (sin
                              maestro: «SIN LABORATORIO»); todos los laboratorios con venta en el rango; var en unidades
                              (ma, mmaa) y en pesos (ventaMmaa); serie = unidades de los 12 meses que terminan en «hasta»;
                              sin S/K; 400 si el año anterior queda fuera de los 24 meses.
     GET /api/categorias    → { meses[12], filas[{ nombre, unidades[12], venta[12], tot{ unidades, venta }, var{ unidades, venta }, hijos[clases] }], total }
                              incluye «NO CATEGORIZADO» como en el Power BI   [MDM + Categorias]
                              API real (07/12): los 12 meses que terminan en «hasta», desde la memoria de unidad de
                              negocio (src/memoria-udn.js, 24 meses); var = 12 meses contra los mismos 12 del año
                              anterior; clase sin maestro = «(sin clase)»; 503 mientras se arma, 400 si pide más atrás.
     Definiciones a confirmar: «Semana» (#Week), recetas, qué es kiosco.

     GET /api/resumen   → tarjeta del FarmaPlus Data Hub. MISMA FORMA que el Gerencial, así el hub
                          la usa sin cambios. Lo pide el servidor del hub (sin CORS).
                          { actualizado: '2026-11-18T13:05:00-03:00',   hora AR de los datos
                            periodo: '2026-11',                          mes de la vista por defecto
                            ventaMes, variacion,                         venta $ del mes y var% MMAA (1 decimal)
                            tickets, ticketPromedio,
                            mesParcial: true,                            el mes todavía no cerró
                            meses: [{ mes:'2025-12', unidades, unidadesAnt }, …12 meses, del más viejo al actual] }
                          Números sin formato, fechas ISO, null si falta.
                          Son los números de la vista por defecto del tablero (mes del último día
                          cerrado, origen Plex): tienen que coincidir con /api/kpis.
                          En la API real: guardado 5 min, nunca espera al DW (corta a los 4,5 s),
                          y si falla devuelve el último resumen bueno; sin ninguno, 500 { error }.
                          API real (10/12, src/resumen.js): origen Plex y S/K prendido (la vista con la que abre);
                          agrega cerrado (último día que muestra) y listo (la memoria ya tiene el último día cerrado)
                          para el mail diario del hub, como el Gerencial.
   ===================================================================== */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
// Los datos inventados y la respuesta de cada ruta viven en datos-mock.js (los comparte con el demo).
const { responder } = require('./datos-mock');

const PUBLIC = path.resolve(process.argv[2] || path.join(__dirname, '..', 'public'));
const PORT = Number(process.argv[3] || process.env.PORT || 3999);
const DEMORA = Number(process.env.MOCK_DEMORA || 350);
const ENV = {
  entorno: process.env.MOCK_ENTORNO || 'prod',
  actualizando: process.env.MOCK_ACTUALIZANDO === '1',
  sinConexion: process.env.MOCK_SIN_CONEXION === '1',
  falla: process.env.MOCK_FALLA === '1',
};

/* ── Servidor ─────────────────────────────────────────────────────── */
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function json(res, code, body) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); }

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (p.startsWith('/api/')) {
    return setTimeout(() => { const r = responder(p, url.searchParams, ENV); json(res, r.status, r.body); }, DEMORA);
  }
  // archivos estáticos (sin salir de PUBLIC)
  const rel = decodeURIComponent(p.endsWith('/') ? p + 'index.html' : p);
  const file = path.resolve(PUBLIC, '.' + rel);
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Mock Tablero General en http://localhost:${PORT}  (sirve ${PUBLIC})`);
  console.log('Desde el celular: http://<IP del Wi-Fi de esta PC>:' + PORT);
});
