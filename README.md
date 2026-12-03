# Tablero General FarmaPlus

Tablero web que reemplaza al **Tablero General** de Power BI (Tablero 13 Comando): la venta de la empresa con sus
variaciones contra el año anterior, el mes anterior y las metas, el cumplimiento por zonal y tienda, el benchmark
de tiendas y el análisis por producto y laboratorio.

> Estado al **03/12/2026**. Documentación técnica en el vault de Obsidian `7 Tableros Web/FarmaPlus-TablerosObsidian`
> (índice: `Tableros/Tablero General/Tablero General.md`); resumen en Notion (PROYECTO WEB → «TABLERO - GENERAL»).

---

## Qué muestra

| Bloque | Qué tiene |
|---|---|
| **Dashboard** | Unidades, venta neta, tickets y ticket promedio del período, con la variación contra el año anterior, el mes anterior, las metas y el día de ayer; evolutivo diario. Interruptor S/K (sin kiosco) |
| **Cumplimiento** | Por zonal y tienda: pesos y unidades contra Meta 1, 2 y 3, con semáforo |
| **Benchmark** | Ranking de tiendas, buscador de productos (por producto o laboratorio) e Info farmacias |
| **Producto y laboratorio** | Tops de caídas y de crecimiento por producto y por laboratorio; categorías mes a mes |

Filtros: fecha (calendario de días, meses o años), origen y sucursales (varias a la vez), canal y zonal. Tema claro
y oscuro, versión celular, carteles «i» con explicaciones.

## Estado

| Parte | Estado |
|---|---|
| 🟡 **Preproducción** | Dashboard con datos reales del Data Warehouse. El resto de las pantallas, con datos inventados mientras se conectan |
| ⚪ **Producción** | Pendiente: después de validar contra Power BI |
| ⏳ **Esperando** | Objetivos (Excel en SharePoint) y la definición de obras sociales |

## Cómo funciona

```
Sistemas → ETL → Data Warehouse (SQL Server) → API Node/Express (Docker) → navegador (HTML + JS plano)
```

Mismo esquema que el Tablero Gerencial: la API guarda en memoria los totales por día y farmacia, y una copia en
disco, así las pantallas responden en milisegundos y nunca esperan al Data Warehouse, incluso durante sus cargas.
El front no calcula: da formato y dibuja. Producción y preproducción corren en contenedores separados.

## Estructura

```
├── README.md          esta página
├── CLAUDE.md          contexto para Claude Code (apunta al vault de Obsidian)
├── cod/
│   ├── api/
│   │   ├── src/       API: index.js (rutas), fuentes.js (tablas del DW), ventas.js, memoria.js, recetas.js,
│   │   │              dashboard.js, mensual.js
│   │   ├── diag/      diagnósticos de solo lectura (se corren en el servidor)
│   │   ├── public/    el tablero (index.html) y el logo
│   │   └── dev/       servidor de prueba con datos inventados (mock.js) y el contrato de la API
│   ├── servidor/      promover.sh (preproducción → producción)
│   └── maquetas/      diseño original de Claude Design
└── img/               logos de origen
```

## Para trabajar en la PC

```bash
node cod/api/dev/mock.js cod/api/public 3999    # tablero con datos inventados en http://localhost:3999
node cod/api/dev/armar-demo.js                   # demo/Tablero_General_demo.html, para mostrar el diseño
```

Las credenciales del Data Warehouse viven solo en el `.env` del servidor: **nunca** se suben al repositorio.

---

Área de BI · FarmaPlus
