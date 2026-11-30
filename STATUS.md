# STATUS — Tablero General FarmaPlus

> **Si sos una sesión nueva de Claude: leé este archivo completo antes de hacer nada.**
> Es el traspaso técnico del proyecto. Mismo esquema que el Tablero Gerencial
> (`../Dashboard/FarmaPlus-TableroGerencial/STATUS.md`), que es la referencia de todo lo que se replica.

**Actualizado:** 24/11/2026

---

## 1. En qué quedamos y qué sigue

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
- **No hay API real todavía**: todo corre contra `cod/api/dev/mock.js`, con datos **todos inventados**.
- El **contrato de la API** ya está alineado con el Gerencial y documentado al principio de `mock.js` (§7).
- **Archivo de demostración** para mostrar el diseño: `node cod/api/dev/armar-demo.js` →
  `demo/Tablero_General_demo.html` (se abre con doble clic, sin servidor ni internet, datos inventados, cartel
  «DEMO»). Volver a generarlo cuando cambie el diseño. `demo/` no se sube al repo.

### Próximos pasos (en orden; uno por vez)

1. **Repo**: ✅ creado el 19/11 (`https://github.com/Farmaplus-DataAI/FarmaPlus-TableroGeneral`, `main`); primer
   commit y push los hace Ignacio. Falta la página en Notion (BI / Base → "Tablero General").
2. **Validar los prototipos** con zonales y encargados (demo), empezando por Cumplimiento, y con eso la estructura del General.
3. **Relevamiento del Power BI** (PROJECT.md §6, pasos 1 a 3). Falta que Ignacio pase:
   - medidas DAX de tarjetas y matriz (Venta neta, Unidades, Tickets, Ticket prom., Var% MMAA, MA, Meta1/2/3,
     **"Históricas"**, **#Week**, **Venta Unidades_ReglaOrigen**, **Venta Unidades_S/K**);
   - de dónde salen **Meta 2 y Meta 3** (el Gerencial solo tiene un "Ppto"), qué clases son **kiosco**, y el
     **cluster** de cada tienda (está en Info Farmacias);
   - tablas / vistas del DW del modelo;
   - export de referencia de un período (para validar).
   (El informe de uso ya está: Objetivos x Tienda = 41 % de las vistas de Red y 54 % de los encargados.)
4. **`doc/01_Contrato_Datos.md`**: cada bloque → dato → tabla → endpoint.
5. **API real**: copiar la base de `cod/api/` del Gerencial (Docker, `db.js`, caché, copia en disco, precalentado,
   `/api/estado`, `/api/resumen`), `fuentes.js`, `test-conexion.js`. Puertos libres en el servidor (ocupados:
   3000-3001 Productividad, 3005-3006 Gerencial). Usuario de solo lectura del DW.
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

### Preguntas abiertas

- Definición de **"Históricas"** (Var% MMAA), **#Week** y **Venta Unidades_ReglaOrigen**: a confirmar.
- **Meta 2 / Meta 3**: ¿de dónde salen? **S/K**: ¿qué clases son kiosco (¿y pañuelitos?) y afecta pesos o solo unidades?
- Comparación interanual con rango parcial: ¿mismos días del año anterior? (pendiente del relevamiento).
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
