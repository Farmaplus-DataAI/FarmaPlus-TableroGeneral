# STATUS — Tablero General FarmaPlus

> **Si sos una sesión nueva de Claude: leé este archivo completo antes de hacer nada.**
> Es el traspaso técnico del proyecto. Mismo esquema que el Tablero Gerencial
> (`../Dashboard/FarmaPlus-TableroGerencial/STATUS.md`), que es la referencia de todo lo que se replica.

**Actualizado:** 19/11/2026

---

## 1. En qué quedamos y qué sigue

**Estado (18/11):**
- **Front del Dashboard terminado contra el mock** (`cod/api/public/index.html`, un solo HTML sin librerías).
  Las otras 11 subpantallas (Resumen KPI, Surtido, Tiendas, Datos maestros) están como **vista provisional**.
- **No hay API real todavía**: todo corre contra `cod/api/dev/mock.js`, con datos **todos inventados**.
- El **contrato de la API** ya está alineado con el Gerencial y documentado al principio de `mock.js` (§7).
- **Archivo de demostración** para mostrar el diseño: `node cod/api/dev/armar-demo.js` →
  `demo/Tablero_General_demo.html` (se abre con doble clic, sin servidor ni internet, datos inventados, cartel
  «DEMO»). Volver a generarlo cuando cambie el diseño. `demo/` no se sube al repo.

### Próximos pasos (en orden; uno por vez)

1. **Repo**: ✅ creado el 19/11 (`https://github.com/Farmaplus-DataAI/FarmaPlus-TableroGeneral`, `main`); primer
   commit y push los hace Ignacio. Falta la página en Notion (BI / Base → "Tablero General").
2. **Relevamiento del Power BI** (PROJECT.md §6, pasos 1 a 3). Falta que Ignacio pase:
   - medidas DAX de tarjetas y matriz (Venta neta, Unidades, Tickets, Ticket prom., Var% MMAA, MA, Meta1, Meta3,
     **"Históricas"**);
   - tablas / vistas del DW del modelo, y de dónde salen Origen, Sucursal, Canal y **Responsable**;
   - export de referencia de un período (para validar);
   - informe de uso (quién entra y a qué hojas): decide qué subpantallas se migran.
3. **`doc/01_Contrato_Datos.md`**: cada bloque → dato → tabla → endpoint.
4. **API real**: copiar la base de `cod/api/` del Gerencial (Docker, `db.js`, caché, copia en disco, precalentado,
   `/api/estado`, `/api/resumen`), `fuentes.js`, `test-conexion.js`. Puertos libres en el servidor (ocupados:
   3000-3001 Productividad, 3005-3006 Gerencial). Usuario de solo lectura del DW.
5. Preproducción → validación contra Power BI → producción → alta en el Data Hub.

### En espera de otros

- Ignacio: material del relevamiento (paso 2).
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

### Preguntas abiertas

- Definición de **"Históricas"** (Var% MMAA) y de **Meta1 / Meta3**: en los carteles «i» figuran como "a confirmar".
- ¿Responsable = Zonal del Gerencial (`comercial.VW_Dim_Farmacia.Responsable`)? Revisar en el relevamiento.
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
| 18/11 | Maqueta de Claude Design pasada a **HTML + JS plano** (sin React ni CDN) con mock propio. **Vidrio estilo Apple** (v2 elegida sobre plana y v3). **Tema claro/oscuro** con fundido, **scroll vivo**, **calendario** como único filtro de fecha, **carteles «i»**. **Contrato alineado con el Gerencial** (`/api/estado`, `/api/filtros`, `/api/kpis`, `promedio`, captura oscura). **Multiselección** en Origen y Sucursales. **`/api/resumen`** en el mock con la forma del Gerencial. README, CLAUDE.md, STATUS.md, .gitignore |

---

## 7. Endpoints

Contrato completo (formas de respuesta) en el comentario del principio de `cod/api/dev/mock.js`.

| Endpoint | Qué devuelve |
|---|---|
| `GET /api/estado` | `{ estado: conectado/actualizando/sin_conexion, entorno, datosDe, ultimoOk, ultimoFallo }`. No toca la base |
| `GET /api/filtros` | `{ actualizado, ultimoDato, origen[], sucursal[{id,nombre,tipo}], canal[], responsable[] }` |
| `GET /api/kpis?desde&hasta&origen&sucursal&canal&responsable` | `{ desde, hasta, metricas:{unidades,venta,tickets,promedio}, diario[] }`. Origen y sucursal aceptan varios separados por coma |
| `GET /api/resumen` | Tarjeta del Data Hub, misma forma que el Gerencial: `{ actualizado, periodo, ventaMes, variacion, tickets, ticketPromedio, mesParcial, meses[12] }` |
| `GET /api/health` | `{ ok }` |
| `?captura=1` | Vista para el mail del hub: 1366 px, oscuro, sin filtros; agrega `#captura-lista` (con `data-error="1"` si falló) |

Variables del mock: `MOCK_DEMORA`, `MOCK_ENTORNO=pre`, `MOCK_ACTUALIZANDO=1`, `MOCK_SIN_CONEXION=1`, `MOCK_FALLA=1`.
