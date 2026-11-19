# Cómo se arma un tablero web FarmaPlus — arquitectura y procedimiento

Plantilla sacada del **Tablero Gerencial** (septiembre a noviembre 2026) para armar otros tableros con la misma
estructura y forma de trabajo. Primero va a ser el **Tablero General** de la empresa (hoy en Power BI).

Acá **no** van las pantallas ni las consultas de un tablero en particular: solo cómo se organiza, se despliega, se
valida y se mantiene. Lo propio de cada tablero se escribe en su `STATUS.md` y en `doc/`.

> Convención: `<tablero>` = nombre corto del tablero nuevo (ej. `tablero-general`), `<Repo>` = nombre del repo
> (ej. `FarmaPlus-TableroGeneral`), `<P>` / `<PP>` = puertos de producción / preproducción.

---

## 1. Arquitectura

```
Sistemas de origen → ETL → SQL Server (DW) → API Node/Express (Docker) → navegador (HTML + JS plano)
                                                   ▲
                       Data Hub (login Entra ID, proxy 443, tarjeta, mail) ┘
```

**Un solo contenedor por entorno:** la API sirve los datos (`/api/*`) **y** el front (`public/`). Sin React, sin build,
sin base propia: el DW es la única fuente.

### Decisiones que se repiten en todo tablero (y por qué)

| Decisión | Por qué |
|---|---|
| **Nadie espera al DW.** Cada respuesta se guarda y se devuelve al instante; si es vieja, se refresca en segundo plano | El DW tarda (segundos o minutos) y se recarga a la 1, 7, 13 y 19 h: durante la carga las consultas no terminan |
| **Copia en disco** de la última respuesta buena (volumen de Docker) | Si el contenedor se reinicia con el DW caído, el tablero igual muestra datos |
| **Precalentado:** al arrancar y cada 20 min (60 en pre) la API pide sola la vista por defecto | La primera persona del día no espera |
| **Memoria de totales** (agregados por día × dimensiones, en RAM y copiados a disco) cuando hay muchos filtros | Todas las pantallas en milisegundos con cualquier filtro; el DW se lee una vez y después solo lo nuevo |
| **`/api/estado`** sin tocar el DW + indicador Conectado / Actualizando / Sin conexión en el front | El usuario sabe si ve datos frescos o guardados |
| **Un solo archivo con los nombres de tablas y columnas** (`fuentes.js`) | Si el DW cambia una tabla, se toca un solo lugar |
| **Consultas parametrizadas** y agregadas en SQL (el DW devuelve totales, no filas) | Seguridad y velocidad |
| **El front no calcula:** da formato y dibuja | Una sola verdad (la API); el front queda liviano |
| **Preproducción separada** con su contenedor, imagen y volumen | Se prueba con datos reales sin tocar producción |
| **Credenciales solo en el `.env` del servidor** | Nunca en el repo, la imagen ni el chat |

---

## 2. Estructura del repo (modelo)

```
<Repo>/
├── README.md            portada en GitHub: qué es, estado, cómo funciona (corto)
├── CLAUDE.md            contexto mínimo para cualquier sesión de Claude (reglas, dónde está cada cosa)
├── STATUS.md            traspaso técnico: en qué quedamos, qué sigue, decisiones, trampas, cronología
├── PROJECT.md           este archivo (copiarlo al repo nuevo y adaptarlo)
├── .gitignore           .env, node_modules, inf/, datos sensibles
├── .claude/launch.json  servidores de prueba para Claude Code (mock)
├── cod/
│   ├── api/
│   │   ├── Dockerfile, docker-compose.yml, .dockerignore
│   │   ├── package.json             scripts: start, test-conexion, salud, medir
│   │   ├── .env.example             nombres de variables, sin valores
│   │   ├── dev/mock.js              servidor con datos inventados (prueba en la PC, sin DW)
│   │   ├── src/
│   │   │   ├── index.js             Express: rutas, caché, copia en disco, precalentado, /api/estado, /api/health
│   │   │   ├── fuentes.js           ÚNICO lugar con nombres de tablas y columnas del DW
│   │   │   ├── db.js                pool mssql, reintento si se cae la conexión
│   │   │   ├── <dominio>.js         consultas y cálculos (en el Gerencial: ventas.js)
│   │   │   ├── memoria.js           (si hace falta) totales en memoria
│   │   │   ├── test-conexion.js     verifica las columnas de fuentes.js contra el DW
│   │   │   └── (diagnósticos)       scripts de solo lectura para correr en el servidor; se borran al cerrarse
│   │   ├── sql/                     consultas de descubrimiento e índices propuestos
│   │   └── public/                  front: index.html + íconos
│   ├── maquetas/                    diseño original (no se toca)
│   └── servidor/promover.sh         copia del script que pasa pre a producción
├── doc/
│   ├── 01_Contrato_Datos.md         bloque del tablero → dato → endpoint
│   ├── 02_Consultas_DW.md           qué consulta al DW (para índices, con el equipo del DW)
│   └── 03_Como_funciona.md          del DW a cada visual, caché y scripts
├── img/                             logos de origen
└── inf/                             exports de Power BI, Excel de referencia (NO se sube)
```

---

## 3. Entornos

| Entorno | Dónde | Para qué |
|---|---|---|
| **Mock** | PC, `node cod/api/dev/mock.js cod/api/public` (puerto 3999) | Front y diseño, sin DW. Desde el celular: IP del Wi-Fi de la PC |
| **Preproducción** | Servidor, `~/<Repo>/api-pre`, puerto `<PP>` | Probar con datos reales. Cartel PREPRODUCCIÓN |
| **Producción** | Servidor, `~/<Repo>/api`, puerto `<P>` | Lo que ven los usuarios. **Nunca se prueba acá** |

En el servidor:

```
~/<Repo>/
├── api/          producción  (contenedor <tablero>)
├── api-pre/      preproducción (contenedor <tablero>-pre)
├── promover.sh   pasa el código de api-pre a api
└── respaldos/    api antes de cada promoción (quedan los últimos 5)
```

**`.env` de `api-pre`** = el de `api` + `PORT=<PP>`, `SUFIJO=-pre`, `ENTORNO=pre`, `PRECALENTAR_MIN=60`.
El de `api` no lleva `SUFIJO` ni `ENTORNO` (`promover.sh` se frena si los encuentra).

**`promover.sh`:** copia solo código (`src`, `public`, `package*.json`, `Dockerfile`, compose), nunca `.env` ni datos;
muestra diferencias, pide confirmación, guarda respaldo y reconstruye. Volver atrás = copiar el respaldo a `api/` y
reconstruir.

---

## 4. Docker

- **`name: <tablero>${SUFIJO:-}`** en el compose. Sin esto, Compose usa el nombre de la carpeta (`api`), igual que
  otros proyectos del servidor, y un `--remove-orphans` borraría sus contenedores.
- Imagen, contenedor y volumen también con `${SUFIJO:-}`: pre nunca pisa producción.
- **`public/` montado de solo lectura:** un cambio de front se sube con `scp` y se ve recargando, sin reconstruir.
- **Volumen `datos`** para la copia en disco (sobrevive a reinicios y `--build`).
- `restart: unless-stopped`, logs rotados (`max-size 10m`, 3 archivos), `TZ=America/Argentina/Buenos_Aires`.
- Dockerfile: `node:20-alpine`, `npm ci --omit=dev` + verificación de que las librerías cargan, `chmod -R a+rX` de
  `src` y `public`, `USER node`, `HEALTHCHECK` contra `/api/health`.
- `DB_TIMEOUT_MS` en el compose (el Gerencial usa 240 s; no pasar de 300, Node corta ahí).

**Nunca:** `docker compose down` ni `--remove-orphans` sin revisar; tocar carpetas o contenedores de otros proyectos;
reiniciar durante las cargas del DW.

---

## 5. Flujo de un cambio

```
editar en la PC → probar en el mock → scp a api-pre → (si cambió src/: docker compose up -d --build)
→ probar en <PP> con datos reales → ./promover.sh → verificar en <P> → anotar en STATUS y Notion
```

- **Backup** antes de cada cambio: `Dashboard/Backup/<AAAA-MM-DD>_<qué>/`.
- **Solo front** (`public/`): `scp` del archivo + Ctrl+F5. **Cambia `src/` o `package*.json`:** `--build` y esperar en
  `docker compose logs -f` el mensaje de datos listos.
- El servidor no tiene credenciales de GitHub: el código llega por `scp` desde la PC.
- **Git:** rama `main`, repo privado del área (`Farmaplus-DataAI`). Commit + push **una vez al terminar el día**;
  `git pull` al empezar. Cuenta compartida en el servidor: `git config --local`, nunca `--global`.

---

## 6. Procedimiento para un tablero nuevo (migración desde Power BI)

1. **Relevar el Power BI:** hojas, visuales, medidas DAX, tablas y relaciones, filtros. Pedir el informe de uso
   (quién entra y a qué hojas). Exportar lo necesario a `inf/` para validar después.
2. **Decidir el alcance con los usuarios:** qué se usa y qué no. **Lo que no se usa no se migra** (ni se consulta ni
   se carga). Prioridad: qué va primero.
3. **Contrato de datos** (`doc/01_Contrato_Datos.md`): cada bloque del front → qué dato necesita → de qué tabla →
   qué endpoint. Medidas con su definición exacta (y si Power BI la calcula mal, anotarlo). Preguntas abiertas.
4. **Descubrir el DW:** `sql/00_descubrimiento.sql`, completar `fuentes.js`, correr `test-conexion.js`. Medir cuánto
   tarda cada consulta (`medir`) antes de decidir si hace falta memoria.
5. **Construir la API:** endpoint por bloque del contrato, con caché, copia en disco y precalentado desde el día uno.
6. **Conectar el front** (ver §7) y armar el `mock.js` con la misma forma de respuesta que la API real.
7. **Validar contra Power BI:** mismo período, mismos filtros, por dimensión (origen, farmacia, mes). Una diferencia
   se explica o se corrige; scripts de validación de solo lectura que se corren en el servidor.
8. **Preproducción → usuarios clave → producción.**
9. **Limpiar:** borrar diagnósticos ya cerrados, consultas y archivos de prueba; documentar lo que queda.

### Una función está terminada cuando…

- Da igual que Power BI, o la diferencia está explicada.
- Se midió cuánto tarda y cuánto pesa.
- Se ve bien en la PC y en el celular.
- Se probó en preproducción con datos reales.
- No dejó archivos ni consultas de prueba.
- Quedó anotada en `STATUS.md`, Notion y Git.

---

## 7. Integrar un front que ya existe

El front va en `cod/api/public/` y lo sirve la misma API (mismo origen: sin CORS). Requisitos:

- **Rutas relativas** a la API (`/api/...`), sin dominio ni puerto fijo.
- **Todas las cifras desde la API.** Nada de datos o cálculos de negocio en el HTML.
- **Librerías:** preferir ninguna o archivos locales en `public/` (el servidor puede no salir a internet; las fuentes
  de Google son una dependencia externa).
- **Estados:** cargando (esqueleto), error con mensaje, y el indicador de `/api/estado`. Descartar respuestas viejas si
  el usuario cambió los filtros mientras tanto.
- **Celular:** vista propia por debajo de 760 px (no solo achicar la de PC).
- **Preproducción:** si `/api/estado` dice `entorno: 'pre'`, mostrar el cartel PREPRODUCCIÓN.
- **Modo captura** `?captura=1` (para el mail del Data Hub, §8).
- Textos escapados (`esc()`) al meter datos en el HTML.

---

## 8. Integración con el Data Hub

El Data Hub (`datahub.farmaplus.com.ar`) es la puerta de entrada a todos los tableros. Cada tablero ofrece:

| Contrato | Qué es |
|---|---|
| **Login** | No lo tiene el tablero: lo hace el hub (Entra ID) en su proxy 443. Los puertos directos se cierran hacia afuera; dirección `<tablero>.datahub.farmaplus.com.ar` |
| **`/api/resumen`** | JSON chico para la tarjeta del hub: números de la vista por defecto, sin formato, fechas ISO, `null` si falta. Guardado 5 min, nunca espera al DW (corta a los 4,5 s), devuelve el último bueno si falla |
| **`?captura=1`** | Vista para la foto y el PDF del mail: ancho fijo 1366 px, sin animaciones ni menú/filtros, filtros por defecto; agrega `<div id="captura-lista">` al terminar de cargar (con `data-error="1"` si algo falló). El Chrome del hub entra por la red interna de Docker |

Documentar cada contrato en los dos lados (el `STATUS.md` del tablero y la doc del hub).

---

## 9. Documentación y seguimiento

| Archivo | Qué tiene | Cuándo se actualiza |
|---|---|---|
| `CLAUDE.md` | Reglas de trabajo, límites (nube vs local), dónde está cada cosa | Cuando cambia una regla o la estructura |
| `STATUS.md` | En qué quedamos, próximos pasos en orden, en espera de otros, decisiones, trampas, cronología | En cada cambio; cronología al cerrar el día |
| `doc/01..03` | Contrato, consultas al DW, cómo funciona | Cuando cambia un endpoint o una consulta |
| Notion (BI / Base) | Bitácora: un bloque por día trabajado, lo más reciente arriba | Al cerrar el día |
| `Dashboard/Backup/` | Copia antes de cada cambio | Antes de tocar |

Una sesión de Claude por proyecto (hub, cada tablero); se integran por contratos documentados, no compartiendo código.

---

## 10. Reglas de trabajo

- Español de Argentina, respuestas breves, **un paso por vez**.
- **Explicar qué se va a hacer y por qué antes de hacerlo**; si falta información, preguntar.
- **Nunca pedir ni aceptar credenciales en el chat.** El `.env` vive solo en el servidor.
- Preguntar antes de correr algo contra el servidor o el DW. **Nunca probar en producción.**
- Los comandos del servidor (`scp`, `docker`) los corre Ignacio y pega la salida.
- Si una verificación de seguridad frena un borrado masivo, no esquivarla.

---

## 11. Trampas conocidas

- SQL Server no acepta `GROUP BY 1,2`.
- `mssql` devuelve `datetime` con `Z` aunque sea hora local: formatear la fecha en SQL como texto.
- `UNION ALL` convierte cada columna al tipo de mayor precedencia: forzar a texto los IDs largos.
- Promedios (ticket promedio, etc.) se calculan como cociente de totales, nunca se promedian ni se suman.
- Contar distintos (`COUNT(DISTINCT …)`) de muchos meses es lo más caro: precalentar o llevarlo a memoria.
- `scp -r` desde Windows/OneDrive deja carpetas de solo lectura: archivos **nuevos** dan `Permission denied`. En el
  servidor: `chmod -R u+rwX .` (y el Dockerfile hace `chmod -R a+rX` de `src` y `public`).
- Heredocs pegados por SSH se rompen: usar `scp` o `nano`.
- Node lee el código al arrancar: cambio en `src/` = `--build`.
- Las vistas filtradas del DW (`VW_*` de pocos meses) no alcanzan para comparar contra el año anterior: revisar el
  rango de cada fuente antes de usarla.

---

## 12. Checklist para arrancar un tablero nuevo

1. Repo privado en `Farmaplus-DataAI` (`<Repo>`, rama `main`), con `.gitignore` copiado de este.
2. Copiar este `PROJECT.md`, y armar `CLAUDE.md` y `STATUS.md` con el mismo formato (vacíos de contenido propio).
3. Página en Notion (BI / Base) para la bitácora.
4. Elegir puertos `<P>` / `<PP>` libres en el servidor (hoy ocupados: 3000-3001 Productividad, 3005-3006 Gerencial;
   revisar con `docker ps`).
5. Copiar la base de `cod/api/` del Gerencial: `Dockerfile`, `docker-compose.yml` (cambiar `name`, imagen, contenedor,
   puerto por defecto), `.dockerignore`, `package.json`, `db.js`, el esqueleto de `index.js` (caché, copia en disco,
   precalentado, `/api/estado`, `/api/health`), `test-conexion.js`, `salud`/`medir` adaptados, `promover.sh`.
6. Pedir al equipo del DW un usuario **de solo lectura** con permiso solo sobre las tablas que se usan.
7. En el servidor: `~/<Repo>/api` y `api-pre`, cada uno con su `.env` (lo completa Ignacio), y `promover.sh` en la raíz.
8. Relevamiento del Power BI y contrato de datos (§6, pasos 1 a 3) **antes** de escribir consultas.
9. Front en `public/` + `mock.js` + entrada en `.claude/launch.json`.
10. Primer despliegue en pre, validación contra Power BI, producción.
11. Alta en el Data Hub: dirección, `/api/resumen`, `?captura=1`, permisos (quién ve qué).
