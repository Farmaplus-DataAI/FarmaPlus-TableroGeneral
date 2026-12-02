# STATUS — Tablero General FarmaPlus

> **Si sos una sesión nueva de Claude: leé este archivo completo antes de hacer nada.**
> Es el traspaso técnico del proyecto. Mismo esquema que el Tablero Gerencial
> (`../../1. Tablero Gerencial/FarmaPlus-TableroGerencial/`), que es la referencia de todo lo que se replica.

**Actualizado:** 02/12/2026

---

## 1. En qué quedamos y qué sigue

**🔜 Migración a Obsidian (empezada el 02/12; retomar acá):** el proyecto se mudó a
`7 Tableros Web/2. Tablero General/` (repo + `Backup/`; la carpeta vieja `0. Tableros/13. Tablero Comando` queda
tal cual). Vault: `7 Tableros Web/FarmaPlus-TablerosObsidian`, carpeta `Tableros/Tablero General/`. Procedimiento:
el prompt de migración de Ignacio (pasos 0-6). **Hechos:** 0 rutas, 1 lectura del vault, 2 carpeta (ya limpia),
3 escaneo y reorganización: `test-conexion.js` a `cod/api/diag/` (Dockerfile, `promover.sh`, `package.json`),
comentarios de `fuentes.js`, `demo/` a `Backup/2026-12-02_demo/`. **Falta:** rebuild de pre con `diag/` (scp de
`diag`, Dockerfile, package.json y `promover.sh`; borrar `src/test-conexion.js` en el servidor) **antes de
promover**; paso 4 (notas en el vault, incluida una nota nueva en `Datos/` para `DW.TH_Recetas`; pedir la página
de Notion), paso 5 (CLAUDE.md corto, README, sacar STATUS/PROJECT/doc del repo a Backup, Notion corto) y paso 6.

**Pedidos de Ignacio (02/12), para los prototipos y para cuando se conecten las hojas:**
1. Cumplimiento: las tarjetas de zonal con **nombre y apellido del zonal** (en el DW ya viene así: `Responsable`).
2. Cumplimiento: en la tabla, «Línea» → **«Unidad de negocio»**.
3. Laboratorio: **tops de caídas y de crecimiento** como en Productos, pero por laboratorio.
4. **Info Farmacias**: agregarla (contenido y ubicación a definir).
5. Dashboard: debajo de las tarjetas, **otras tarjetas con los mismos totalizadores enfocadas a obras sociales**,
   visualmente distintas.
6. **Filtro de obras sociales** (como el Gerencial: con / sin OS).
7. **Esperar la documentación de Victor** sobre cómo trabajan los productos de obras sociales (define 5 y 6).
8. Buscador de productos: **buscar también por laboratorio**.
**Hechos en el prototipo (02/12):** 1 (mock con nombres inventados; el DW ya trae `Responsable`), 2, 3
(`/api/laboratorios` + `caidas`/`crecimiento`) y 8 (selector «Buscar por: Producto | Laboratorio»,
`/api/productos?por=laboratorio`) y 4 (**Info farmacias** como subhoja de Benchmark: maestro de farmacias +
venta del rango, `/api/farmacias`; propuesta aceptada por Ignacio). **Faltan:** 5 y 6 (esperan la documentación
de Victor). También se arregló Cumplimiento (se había perdido el orden por defecto).
Nota: el mock del Gerencial también usa el puerto 3999; para probar los dos a la vez hay una configuración
`mock-tablero-general-3998` en `.claude/launch.json`.

**Arranque sin esperar al DW (02/12):** en pre, al reconstruir cerca de la recarga de las 13 h el tablero tardó:
el DW cortó la consulta de fechas por un bloqueo (*deadlock victim*) y `/api/filtros` volvió a ir al DW en plena
recarga. Arreglo: `ventas.js` guarda fechas, farmacias y zonales en `datos/dimensiones.json` y responde con eso
(refresca en segundo plano); `dashboard.js` espera al DW como mucho 8 s si nunca se cargaron (respaldo: fechas de
la memoria, códigos en vez de nombres); `index.js` reintenta a los 2 min (hasta 3 veces) si la falla es pasajera
(bloqueo, timeout). Probado con DW falso: con copia y DW colgado, filtros y tarjetas en 2 ms. **Subido a pre y
funcionando** (02/12: «Dimensiones: copia en disco cargada»). Ajuste: el precalentado también carga farmacias y
zonales (antes solo se pedían al abrir el tablero y la copia quedaba con 0 farmacias): subido y verificado en pre (copia con 172 farmacias).

**⚠️ PRIORIDAD PENDIENTE — validaciones contra el Power BI (postergadas por Ignacio el 02/12):**
- Dashboard: unidades S/K nov-2026 Plex (esperado ~1.664.638 vs 1.666.263) y sin filtro de origen (Líder);
  diferencias chicas de venta y tickets (−0,09 %).
- Mes a mes contra Resumen KPI (Plex): venta, tickets, unidades S/K y recetas (recetas puede dar distinto: el BI
  contaba líneas de venta con receta).
- Recetas: farmacias 41, 52, 3863 y 3886 tienen recetas pero no venta en 90 días (¿cerradas o código nuevo?).
Recetas en pre: armadas en 32 s; 98 de 102 farmacias coinciden con la venta (mismo código).

**02/12 — cambios de diseño pedidos por Ignacio:**
- **Mes a mes sale del menú** (no se entendía qué mostraba). `renderMesAMes` y `/api/mensual` quedan hechos por si
  sus gráficos pasan a otra hoja (a decidir).
- **Tarjetas del Dashboard:** se quiere que los cuatro totalizadores tengan el mismo peso (hoy la venta es
  protagonista). Modelos para elegir en `demo/modelos-tarjetas.html` (A clásica pareja, B con evolución,
  C barras de comparación, D semáforo, E variación protagonista; datos inventados). **Elegido: A.** Ignacio pidió
  probar **liquid glass**: en la misma página, A con vidrio actual contra A con liquid glass (refracción con filtro
  SVG `feDisplacementMap` sobre `backdrop-filter`, solo Chrome/Edge; brillo en el borde con sombras internas; en
  Safari/Firefox queda como el vidrio actual). **Aplicado al Dashboard (02/12):** «01 · Lectura rápida» son 4
  tarjetas iguales (Modelo A) con liquid glass, sin el fondo de la demo: el fondo del tablero un poco más intenso
  detrás de las tarjetas y una trama muy suave. Se sacó el texto de lectura que hablaba solo de la venta. Respaldo
  sin vidrio en captura, transparencia reducida, alto contraste y navegadores sin `backdrop-filter`. Probado con
  el mock (temas, celular, captura). **Matriz comparativa sacada** (repetía las tarjetas): el Dashboard queda
  01 · Lectura rápida + 02 · Evolutivo diario.

**Para retomar (30/11 → próxima sesión):**
1. ✅ **«Recetas» = recetas reales de `DW.TH_Recetas`** (decidido 01/12; solo Plex, desde 2025). Regla: recetas
   distintas por `Sucursal` + `IDReceta` **sin NC** (como los tickets); unidades = `Cantidad` restando las NC;
   fecha `FechaDispensacion`. Tipos (documentación, 01/12): FV = factura de venta, TF = ticket fiscal, RM =
   recibo manual (los tres cuentan) y NC = nota de crédito (se excluye). Detalle en el paso 3 de abajo. **Solo números generales** (total de recetas por mes,
   contra el año anterior, con los filtros del tablero): el detalle de recetas (obra social, producto, paciente)
   va en el **Tablero de Compras**, no en el General.
   **Dashboard conectado (01/12, falta probarlo en pre):** `src/memoria.js` (totales por día × farmacia × origen ×
   canal desde `MEMORIA_DESDE`, por defecto 2023-01-01, con copia en disco y refrescos como el Gerencial),
   `src/ventas.js` (fechas, farmacias, zonales: copiados del Gerencial) y `src/dashboard.js` (`/api/filtros`,
   `/api/kpis`). Mientras la memoria se arma la primera vez, responden 503 «se están cargando». MMAA y MA corren
   el rango 12 y 1 meses (mes entero contra mes entero); metas en `null`. Se sacó «Históricas» de la matriz. El
   pie dice qué es real y qué inventado (`mock: 'parcial'`). Probado en la PC con un DW falso. `explorar-2.js`
   borrado. **01/12 en pre:** memoria armada en 279 s (131.532 filas, ene-2023 a 30/11). **Validación nov-2026,
   Plex, contra el Power BI:** venta $40.676 vs $40.712 mill. (−0,09 %), tickets 977.412 vs 978.314 (−0,09 %),
   ticket prom., Var% MMAA de venta y «ayer» de venta y tickets iguales. **Unidades +7,5 %** (1.791.823 vs
   1.666.263; ayer 53.857 vs 50.632). Descartado que sean las NC (ya vienen en negativo) o decimales: **el DW da
   exactamente lo del tablero**, el Power BI cuenta 125.560 unidades menos. Sospecha: deja afuera líneas con
   unidades y sin venta (regalos, promos, bolsas) u otro grupo; `diag-unidades.js` (2ª vuelta) lo busca.
   **Resultado:** no hay líneas sin venta (116 unidades). `ALIMENTOS Y BEBIDAS` = 127.185 unidades ($169 mill.):
   1.791.823 − 127.185 = 1.664.638 ≈ Power BI 1.666.263 (+0,1 %, la misma diferencia chica que venta y tickets).
   **La tarjeta del Power BI usa la regla de origen** (Plex S/K, Líder con kiosco; confirmado por Ignacio). Hecho
   (01/12): la memoria guarda las unidades de kiosco por fila (formato 2: **se rearma al subirlo**), `/api/kpis`
   acepta `sinKiosco=1` y el front tiene el interruptor. En pre la memoria tarda ~13 min en armarse (16 s por
   mes por el cruce con el maestro; se puede bajar a ~5 min leyendo una vez la lista de productos de kiosco).
   La validación de unidades sigue en otra ventana.
   **Mes a mes conectado (02/12, falta probarlo en pre):** `src/mensual.js` (`/api/mensual`: venta, tickets y
   unidades S/K de la memoria; meses del año de «hasta», el mes en curso contra los mismos días; YTD solo con
   meses que tienen los dos años) y `src/recetas.js` (memoria de recetas por día × farmacia desde
   `DW.TH_Recetas`, solo conteos, sin NC; copia en disco `recetas.json`). Recetas = `null` si el origen no
   incluye Plex; el canal no aplica. Al armarse, el log controla que los códigos de farmacia de recetas
   coincidan con los de la venta.
   Después: seguir con Mes a mes.
2. ✅ **`doc/01_Contrato_Datos.md`** (01/12: fuentes, reglas, filtros y estado de cada pantalla). Sigue: **conectar las
   pantallas al DW de a una**, arrancando por Dashboard (`/api/filtros` + `/api/kpis`, reutilizando `ventas.js` y
   la memoria del Gerencial). Cada una se prueba en pre (3008) antes de seguir.
3. Borrar `src/explorar-2.js` (PC y servidor) cuando se cierre recetas.

**Estado (24/11):**
- **Estructura del relevamiento** (Notion de Victor, 24/11): Dashboard + **Cumplimiento** (Objetivos x Tienda) +
  **Benchmark de tiendas** (Bench Tiendas, Benchmark Tienda/Catman, Bench Tienda/Producto como buscador) +
  **Producto y laboratorio** (Producto, Laboratorio, MDM). Analizada: **viable**, reutiliza memorias y objetivos del
  Gerencial. La navegación del tablero ya usa esos 4 bloques.
- **Prototipos de TODAS las pantallas** contra el mock (`cod/api/public/index.html`), para **validar con zonales y
  encargados** antes de construir la API:
  - **Dashboard** › Dashboard (terminado) y **Mes a mes** (Resumen KPI: venta, unidades S/K, tickets y recetas por mes
    contra el año anterior, con YTD).
  - **Cumplimiento** › Por zonal y tienda (Objetivos x Tienda): total compañía en pesos y unidades contra Meta 1/2/3,
    tarjetas por zonal (tocar = filtrar), árbol zonal › tienda › línea › clase con semáforo, interruptor S/K.
  - **Benchmark** › **Ranking de tiendas** (Bench Tiendas + Catman: variación semana / mes / año / Meta 1, ticket
    prom., $ por unidad, un. por ticket, cluster; Unidades o Pesos; filtro de cluster) y **Buscador de productos**
    (Bench Tienda/Producto: buscás el producto y ves sus tiendas).
  - **Producto y laboratorio** › **Productos** (top 20 de caídas y de crecimiento + variación por farmacia),
    **Laboratorio** (tabla con evolución de 12 meses) y **Categorías** (MDM: unidad de negocio › clase, mes a mes).
  - Fuera por ahora (a decidir): Geolocalización e Info Farmacias.
- **API: esqueleto en preproducción** (30/11): `http://172.30.40.67:3008`, conectado al DW. Las pantallas todavía
  responden con datos inventados (`MOCK=1`); producción (3007) no está levantada.
- El **contrato de la API** ya está alineado con el Gerencial y documentado al principio de `mock.js` (§7).
- **Archivo de demostración** para mostrar el diseño: `node cod/api/dev/armar-demo.js` →
  `demo/Tablero_General_demo.html` (se abre con doble clic, sin servidor ni internet, datos inventados, cartel
  «DEMO»). Volver a generarlo cuando cambie el diseño. `demo/` no se sube al repo.

### Próximos pasos (en orden; uno por vez)

1. **Repo**: ✅ creado el 19/11 (`https://github.com/Farmaplus-DataAI/FarmaPlus-TableroGeneral`, `main`); primer
   commit y push los hace Ignacio. Falta la página en Notion (BI / Base → "Tablero General").
2. **Validar los prototipos** con zonales y encargados (demo), empezando por Cumplimiento, y con eso la estructura del General.
3. **Relevamiento del Power BI** (PROJECT.md §6, pasos 1 a 3). **Medidas DAX: ✅ 30/11** (Excel de Ignacio,
   `Escritorio/Documentacion/Tablero 13/Extrac_Dax_Studio_TB13.xlsx`; decisiones en la tabla de abajo).
   **Fuentes: las del Gerencial** (`../Dashboard/FarmaPlus-TableroGerencial/doc/Fuentes_DW_para_General.md` y su
   `cod/api/src/fuentes.js`): no se copian las consultas del Power BI. Exploración del DW (30/11, `explorar.js`
   en el servidor, ya borrado):
   - ✅ **descripción, laboratorio y marca**: en el MDP (`DESCRIPCION`, `Laboratorio`, `Marca`). De 134.321
     productos, 536 sin descripción (→ «(sin descripción)», como el BI) y 19.034 sin laboratorio (→ «SIN
     LABORATORIO»); 1.492 laboratorios;
   - ✅ **cluster**: `comercial.VW_Dim_Farmacia.cluster` = A (5), B (16), C (16), D (25), E (6); 102 farmacias sin
     cluster (25 de ellas con `Visible = 'No'`) → «Sin cluster»;
   - ✅ **kiosco**: el MDP lo escribe exactamente `ALIMENTOS Y BEBIDAS`;
   - ⏳ **recetas** (`explorar-2.js`, 30/11): `DW.TH_Recetas` es una fila por **línea** de receta, **solo Plex y
     desde 2025-01-01** (13.298 líneas sin `FechaDispensacion`). **Tiene datos personales de pacientes: nunca
     `SELECT *`.** Oct-2026: 714.337 líneas, 546.585 recetas (`IDReceta`, igual por sucursal), 796.720 unidades
     (`Cantidad`). `TotReceta` es el total de la cabecera repetido en cada línea: no se suma. `Tipo` = FV / NC /
     RM / TF. Las vistas del BI (`comercial.VW_TH_Recetas` y `_2`) NO usan esta tabla: cuentan **líneas de venta
     con `Receta = 'Si'`** de `dw.TH_Ventas` (la `_1` además las duplica por cada obra social del UNPIVOT).
     **A decidir con Ignacio:** qué es «Recetas» (recetas reales de TH_Recetas, solo Plex, o ventas con receta de
     las tablas gold, todos los orígenes desde 2019), qué fecha, y qué hacer con NC / RM / TF.
   Falta también el export de referencia de un período (para validar).
   (El informe de uso ya está: Objetivos x Tienda = 41 % de las vistas de Red y 54 % de los encargados.)
4. **`doc/01_Contrato_Datos.md`**: cada bloque → dato → tabla → endpoint.
5. **API real**: **esqueleto ✅ 30/11** (`cod/api/`: Dockerfile, compose `tablero-general${SUFIJO}`, `db.js` y
   `fuentes.js` del Gerencial, `index.js`, `test-conexion.js`; `cod/servidor/promover.sh`). Hoy: `/api/health` y
   `/api/estado` reales (prueba el DW con `SELECT 1` cada 10 min); el resto de las rutas responde con los datos
   inventados si `MOCK=1` (el pie dice "DATOS INVENTADOS"), o 503 sin `MOCK`. Probado en la PC sin DW.
   **Puertos: 3007 producción / 3008 preproducción** (ocupados: 3000-3001 Productividad, 3005-3006 Gerencial;
   confirmar con `docker ps`). Servidor: `~/FarmaPlus-TableroGeneral/api-pre` (primero) y `api`. El `.env` se
   copia del Gerencial en el servidor (mismas credenciales del DW). **30/11: levantado en pre (3008) y
   `test-conexion` OK** (las 7 fuentes; Estilo Salud no tiene `Cod_Barras`, que no se usa). Falta `api`
   (producción) y, después,
   los scripts de exploración (recetas, laboratorio, cluster, kiosco) y conectar las pantallas de a una
   (caché, copia en disco, precalentado y `/api/resumen` como el Gerencial).
6. Preproducción → validación contra Power BI → producción → alta en el Data Hub.

### En espera de otros

- Ignacio / Victor: sesiones con zonales y encargados (paso 2); material del relevamiento (paso 3).
- Decidir si **Geolocalización** (mapa vs Meta 1) e **Info Farmacias** (maestro) entran al General; la estructura
  propuesta no las ubica. **Resumen KPI** se propone como vista "Mes a mes" del Dashboard (su gráfico de Tickets
  está vacío en el Power BI: roto).
- Equipo del DW: usuario de solo lectura (cuando se pida).

### Decisiones cerradas

| Fecha | Decisión |
|---|---|
| 18/11 | Diseño **v2 con vidrio estilo Apple** (se descartaron la versión plana y la v3 con más vidrio). Vidrio para el marco; superficies con datos casi opacas |
| 18/11 | **Tema claro y oscuro** con botón sol/luna y fundido (View Transitions). Al abrir sigue el tema de Windows; guarda la elección en `tg-tema` = `claro`/`oscuro` (misma clave que el Gerencial) |
| 18/11 | **Un solo filtro de Fecha** (calendario estilo Windows: días → meses → años, atajos). Se sacaron "Año, Mes" y "Day Number" |
| 18/11 | **El rango de fechas filtra TODO el tablero** (KPIs, matriz y evolutivo), igual que en Power BI — confirmado por Ignacio |
| 18/11 | **Origen y Sucursales con multiselección** (coma en la URL, buscador desde 8 opciones), como el Gerencial |
| 18/11 | Origen arranca en **Plex** (así abre el Power BI). Rango por defecto: del 1° del mes de `actualizado` hasta `actualizado` |
| 18/11 | **Contrato igual al Gerencial**: `/api/estado`, `/api/filtros`, `/api/kpis` (no `/api/dashboard`), métrica `promedio` (no `ticketProm`), errores `{ error }` con 500/503 |
| 18/11 | **Captura `?captura=1` en tema oscuro**, sin vidrio ni animaciones, como el Gerencial (el mail del hub sale parejo) |
| 18/11 | **El mock es 100 % inventado**: se reemplazaron los números que la maqueta había transcripto de una captura de Power BI. Ningún número real fuera del DW hasta validar |
| 18/11 | Scroll vivo (los bloques aparecen al entrar en pantalla, una vez por vista) y carteles «i» en cada sección |
| 24/11 | **Meta 1, 2 y 3** son objetivos escalonados (cada uno más exigente) y los tres son oficiales (relevamiento) |
| 24/11 | **Responsable = zonal** (en Info Farmacias la columna Zonal tiene los mismos nombres): mismo dato que el filtro Zonal del Gerencial (`comercial.VW_Dim_Farmacia`) |
| 24/11 | Navegación por los **4 bloques** del relevamiento. **"S/K" es un interruptor**, no una columna. Cumplimiento muestra **pesos y unidades** siempre (pueden ir en sentidos distintos) |
| 24/11 | Semáforo de cumplimiento = el de banderas del Gerencial: verde ≥ meta, ámbar hasta 2 % abajo, rojo más abajo. La variación de un nodo compara solo lo que tiene meta; «—» = sin meta |
| 24/11 | Cada pantalla pide sus datos al abrirse o al cambiar filtros (`firma` de filtros): cambiar un filtro no recarga las otras pantallas hasta volver a ellas |
| 30/11 | **Fuentes = las vistas gold que usa el Gerencial** (las consultas del Power BI se migraron al DW): venta = UNION ALL de las 4 tablas `gold.FACT_*_CCI`, farmacias de `gold.FACT_Venta_Diaria_CCI` + `comercial.VW_Dim_Farmacia`, productos del MDP `DW.VW_TR_MaestroProductos_Prep`. **Recetas** de `DW.TH_Recetas` |
| 30/11 | **S/K** = todo menos la unidad de negocio `ALIMENTOS Y BEBIDAS` (DAX `Venta Unidades_S/K`) |
| 01/12 | **S/K afecta SOLO a las unidades**, nunca a la venta ni a los tickets (corrige lo del 30/11). **Regla de origen** (DAX `Venta Unidades_ReglaOrigen`, la de la tarjeta del Power BI): Plex sin kiosco, Líder (y Bauza) con kiosco; en `fuentes.js` `KIOSCO.origenes`. **Interruptor S/K en el Dashboard**, compartido con Cumplimiento, arranca prendido |
| 30/11 | **Meta 1** = Ppto · **Meta 2** = Meta 2 · **Meta 3** = Acel 1 (Acel 2 no se usa). Las medidas las armamos nosotros; los objetivos salen de un **Excel en SharePoint** (se ve al llegar a ese punto) |
| 30/11 | **#Week** como en el DAX: el mismo rango corrido 7 días (con un mes entero no es «la semana anterior»; tenerlo en cuenta) |
| 30/11 | **Errores del Power BI que se corrigen, no se copian:** variación sin período anterior o con meta 0 = vacío (`null`), no 0 % (`DIVIDE(x,y,1)-1`, Acel con 0 → 0 %); ticket prom. MA = venta neta MA ÷ tickets MA (el BI mezcla bruta, o venta actual ÷ tickets MA); nada del parche `2.Tickets` (solo 2023-24); tickets por día + farmacia + ticket (el BI los cuenta en total y en Líder da de menos) |
| 30/11 | **Fuera del General:** costos y margen (CMV, Contribución, $ sin IVA), reglas comerciales (RC_), «Históricas» y «Venta Unidades_ReglaOrigen» (no están en la documentación: no son importantes) |

### Preguntas abiertas

- Comparación interanual con rango parcial: ¿mismos días del año anterior? (el Gerencial usa los mismos días; para un día suelto, 364 días antes).
- ¿El General también arranca en tema oscuro como el Gerencial? Hoy sigue el tema de Windows.

---

## 1b. Repositorio y despliegue

Igual que el Gerencial (ver su STATUS §1b y PROJECT.md §5):

```
editar en la PC → probar en el mock → scp a api-pre → probar con datos reales → ./promover.sh → verificar
```

- Comandos **locales** de rutina (carpetas, `git` en la PC): los corre Claude. Los del **servidor y el DW**
  (`scp`, `docker`, consultas): los corre Ignacio y pega la salida. Commit y push solo cuando Ignacio lo pide.
- Repo: `https://github.com/Farmaplus-DataAI/FarmaPlus-TableroGeneral` (remoto `origin`, rama `main`), desde el 19/11.
- **El mock no queda prendido**: si `localhost:3999` da error, levantarlo con
  `node cod/api/dev/mock.js cod/api/public 3999` (se apaga al cerrar la terminal o reiniciar la PC).
- Commit + push una vez al terminar el día; `git pull` al empezar.

---

## 2. Arquitectura

```
Sistemas → ETL → SQL Server (DW) → API Node/Express (Docker) → navegador (HTML + JS plano)
                                          ▲
                Data Hub (login Entra ID, proxy 443, tarjeta, mail) ┘
```

Un solo contenedor por entorno sirve `/api/*` y el front (`public/`). Detalle en PROJECT.md §1.

---

## 3. Estructura

```
├── README.md · CLAUDE.md · STATUS.md · PROJECT.md · .gitignore · .gitattributes
├── .claude/launch.json        mock para Claude Code (puerto 3999)
├── cod/
│   ├── api/
│   │   ├── public/            index.html + assets/logo-farmaplus.png
│   │   └── dev/
│   │       ├── mock.js        servidor de prueba sin dependencias + contrato de la API
│   │       ├── datos-mock.js  datos inventados y respuesta de cada ruta (lo comparten mock y demo)
│   │       └── armar-demo.js  genera demo/Tablero_General_demo.html (archivo autónomo para mostrar)
│   └── maquetas/              TableroGeneral_Frontend (Claude Design; no se toca)
├── doc/                       (a completar: 01_Contrato_Datos, 02_Consultas_DW, 03_Como_funciona)
├── demo/                      archivo de demostración generado (no se sube)
├── img/                       logos de origen
└── inf/                       exports de Power BI (no se sube)
```

---

## 4. Trampas conocidas

- **Abrir `index.html` con doble clic no anda** ("Failed to fetch"): necesita el mock o la API (mismo origen).
- Después de cambiar `mock.js` hay que **reiniciar el mock** (Node lee el código al arrancar).
- La maqueta original (`cod/maquetas/*/*.dc.html`), su miniatura (`.thumbnail`) y las capturas de Power BI
  (`uploads/pasted-*`) tienen **números reales**: están en `.gitignore`, quedan solo en la PC (OneDrive).
- Las heredadas del Gerencial (PROJECT.md §11): `GROUP BY 1,2`, fechas con `Z` de `mssql`, `UNION ALL` y tipos,
  promedios como cociente de totales, `COUNT(DISTINCT)` caro, `scp -r` desde OneDrive deja carpetas de solo lectura.

---

## 5. Cómo trabaja el usuario

Español de Argentina, respuestas breves, un paso por vez, explicar antes de hacer, preguntar si falta información.
Nunca credenciales en el chat. Los comandos del servidor y el DW los corre él; los locales de rutina, Claude.

---

## 6. Cronología

| Día | Qué se hizo |
|---|---|
| 02/12 | **Mes a mes** conectado (`/api/mensual` + memoria de recetas desde `DW.TH_Recetas`, solo conteos; en pre: 32 s, códigos de farmacia iguales a la venta) y después **sacado del menú** por pedido del área. **Tarjetas del Dashboard rediseñadas**: 5 modelos (`demo/modelos-tarjetas.html`), elegido el A, con **liquid glass** (refracción SVG en Chrome/Edge, brillo en el borde, fondo apenas más intenso). **Matriz comparativa sacada**. Validaciones contra el Power BI postergadas (prioridad pendiente) |
| 01/12 | Regla de recetas cerrada (sin NC; FV, TF y RM cuentan). **`doc/01_Contrato_Datos.md`**. **Dashboard conectado al DW**: memoria de totales por día (`memoria.js`), `/api/filtros` y `/api/kpis`; «Históricas» sacada. Validación nov-2026 Plex: venta y tickets −0,09 %; unidades +7,5 % → el BI usa **unidades S/K con regla de origen** (Plex sin kiosco, Líder con kiosco). **S/K solo afecta unidades**; interruptor S/K en el Dashboard. Memoria rearmada en pre (13 min) |
| 30/11 | **Medidas DAX del TB13 analizadas** (Excel de Ignacio): S/K = sin `ALIMENTOS Y BEBIDAS` (unidades y pesos), Meta 1 = Ppto, Meta 3 = Acel 1; errores del BI que se corrigen; costos, margen y reglas comerciales fuera. **Fuentes = las gold del Gerencial**. **Esqueleto de la API** (Docker, conexión al DW, `/api/estado` real, pantallas con datos inventados) **levantado en pre (3008)**, `test-conexion` OK. **Exploración del DW**: descripción, laboratorio y marca en el MDP; cluster en `VW_Dim_Farmacia`; kiosco confirmado; recetas en `DW.TH_Recetas` (solo Plex desde 2025, datos personales: nunca `SELECT *`), definición pendiente |
| 24/11 | Análisis del **relevamiento de Victor** y de las 13 páginas del Power BI: estructura propuesta viable (responsable = zonal; faltan Meta 2/3, S/K y cluster; Resumen KPI con Tickets roto). **Navegación por 4 bloques** y **prototipos de todas las pantallas** (Mes a mes, Cumplimiento, Ranking de tiendas, Buscador de productos, Productos, Laboratorio, Categorías) con sus endpoints en el mock (datos, zonales, productos y laboratorios inventados). Tabla reutilizable (orden, árbol, columna fija en celular). Arreglos: transiciones cortadas ya no dejan error en consola; en celular el estado es solo el punto y los gráficos mes a mes se leen. Demo regenerado |
| 19/11 | Repo en GitHub (`Farmaplus-DataAI/FarmaPlus-TableroGeneral`), primer push. Mock 100 % inventado; maqueta original y capturas fuera del repo. Archivo de demostración (`armar-demo.js`) |
| 18/11 | Maqueta de Claude Design pasada a **HTML + JS plano** (sin React ni CDN) con mock propio. **Vidrio estilo Apple** (v2 elegida sobre plana y v3). **Tema claro/oscuro** con fundido, **scroll vivo**, **calendario** como único filtro de fecha, **carteles «i»**. **Contrato alineado con el Gerencial** (`/api/estado`, `/api/filtros`, `/api/kpis`, `promedio`, captura oscura). **Multiselección** en Origen y Sucursales. **`/api/resumen`** en el mock con la forma del Gerencial. README, CLAUDE.md, STATUS.md, .gitignore |

---

## 7. Endpoints

Contrato completo (formas de respuesta) en el comentario del principio de `cod/api/dev/mock.js`.

| Endpoint | Qué devuelve |
|---|---|
| `GET /api/estado` | `{ estado: conectado/actualizando/sin_conexion, entorno, datosDe, ultimoOk, ultimoFallo }`. No toca la base |
| `GET /api/filtros` | `{ actualizado, ultimoDato, origen[], sucursal[{id,nombre,tipo}], canal[], responsable[] }` |
| `GET /api/kpis?desde&hasta&origen&sucursal&canal&responsable` | `{ desde, hasta, metricas:{unidades,venta,tickets,promedio}, diario[] }`. Origen y sucursal aceptan varios separados por coma |
| `GET /api/cumplimiento?<filtros>&sinKiosco=1` | Objetivos x Tienda: `{ desde, hasta, sinKiosco, total, zonales[] }`, árbol zonal › tienda › línea › clase con `var` contra Meta 1/2/3 en unidades y pesos (prototipo, solo mock) |
| `GET /api/mensual` | Resumen KPI: mes a mes del año contra el anterior + YTD (prototipo) |
| `GET /api/benchmark?…&cluster=` | Ranking de tiendas y variación por clase (prototipo) |
| `GET /api/productos?…&q=` · `GET /api/producto?…&id=` | Buscador de productos y sus tiendas (prototipo) |
| `GET /api/variaciones` | Top 20 de caídas y de crecimiento + variación por farmacia (prototipo) |
| `GET /api/laboratorios` · `GET /api/categorias` | Laboratorio con serie de 12 meses · unidad de negocio › clase mes a mes (prototipo) |
| `GET /api/resumen` | Tarjeta del Data Hub, misma forma que el Gerencial: `{ actualizado, periodo, ventaMes, variacion, tickets, ticketPromedio, mesParcial, meses[12] }` |
| `GET /api/health` | `{ ok }` |
| `?captura=1` | Vista para el mail del hub: 1366 px, oscuro, sin filtros; agrega `#captura-lista` (con `data-error="1"` si falló) |

Variables del mock: `MOCK_DEMORA`, `MOCK_ENTORNO=pre`, `MOCK_ACTUALIZANDO=1`, `MOCK_SIN_CONEXION=1`, `MOCK_FALLA=1`.
