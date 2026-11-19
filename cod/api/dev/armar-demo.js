/* =====================================================================
   Arma el ARCHIVO DE DEMOSTRACIÓN del Tablero General: un solo .html que se abre con doble clic
   (sin servidor, sin internet, sin instalar nada), para mostrar el diseño a quien sea.

   Uso:   node cod/api/dev/armar-demo.js
   Sale:  demo/Tablero_General_demo.html   (carpeta fuera del repo, ver .gitignore)

   Qué hace:
     - toma el tablero de verdad (cod/api/public/index.html), sin cambiarlo;
     - mete adentro el logo (como imagen embebida) y los datos INVENTADOS de datos-mock.js;
     - reemplaza los pedidos a /api/... por respuestas armadas en el propio navegador;
     - agrega un cartel «DEMO · datos inventados».
   Volver a correrlo cada vez que cambie el diseño: el demo queda igual al tablero.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..', '..', '..');
const PUBLIC = path.join(RAIZ, 'cod', 'api', 'public');
const SALIDA = path.join(RAIZ, 'demo', 'Tablero_General_demo.html');

let html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(PUBLIC, 'assets', 'logo-farmaplus.png')).toString('base64');
const datos = fs.readFileSync(path.join(__dirname, 'datos-mock.js'), 'utf8');

// 1. Logo embebido (favicon y encabezado)
html = html.split('assets/logo-farmaplus.png').join(logo);

// 2. Datos y «API» dentro del archivo, antes del script del tablero
const simulador = `
<script>
${datos.replace(/<\/script/gi, '<\\/script')}
</script>
<script>
/* DEMO: los pedidos a /api/... se contestan acá mismo con los datos inventados de datos-mock.js */
(function () {
  const original = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (url, opciones) {
    const u = new URL(String(url), 'http://demo.local/');
    if (!u.pathname.startsWith('/api/')) return original ? original(url, opciones) : Promise.reject(new Error('sin red'));
    const r = window.DATOS_MOCK.responder(u.pathname, u.searchParams, {});
    return new Promise((ok, no) => {
      const senal = opciones && opciones.signal;
      const t = setTimeout(() => ok(new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } })), 250);
      if (senal) senal.addEventListener('abort', () => { clearTimeout(t); no(new DOMException('Cancelado', 'AbortError')); });
    });
  };
})();
</script>
<style>
.demo-cartel{position:fixed;left:16px;bottom:16px;z-index:50;display:flex;align-items:center;gap:8px;padding:7px 12px;border-radius:999px;
  font-family:var(--mono);font-size:10.5px;letter-spacing:.1em;color:var(--warn);background:var(--glass-pop);
  -webkit-backdrop-filter:var(--glass-blur-pop);backdrop-filter:var(--glass-blur-pop);border:1px dashed var(--warn);
  box-shadow:var(--glass-spec),0 8px 24px -8px rgba(0,0,0,.3);pointer-events:none}
.demo-cartel i{width:7px;height:7px;border-radius:50%;background:var(--warn)}
@media (max-width:759px){.demo-cartel{left:50%;transform:translateX(-50%);bottom:10px}}
</style>
`;
const marca = "<script>\n'use strict';";
if (!html.includes(marca)) throw new Error('No encontré el script principal de index.html: revisar armar-demo.js');
html = html.replace(marca, () => simulador + marca);   // con función: el código trae «$» que replace interpretaría

// 3. Cartel de demo
html = html.replace('<div class="fondo" aria-hidden="true"></div>',
  '<div class="fondo" aria-hidden="true"></div>\n<div class="demo-cartel" role="note"><i></i>DEMO · DATOS INVENTADOS</div>');
html = html.replace('<title>Tablero General · FarmaPlus</title>', '<title>Tablero General · FarmaPlus (demo)</title>');
html = html.replace('DATOS INVENTADOS · SERVIDOR DE PRUEBA (MOCK)', 'DATOS INVENTADOS · ARCHIVO DE DEMOSTRACIÓN');

fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
fs.writeFileSync(SALIDA, html);
console.log(`Demo armado: ${SALIDA} (${Math.round(html.length / 1024)} KB)`);
