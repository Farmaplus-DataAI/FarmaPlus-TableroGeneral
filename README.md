# Tablero General FarmaPlus

Tablero web que reemplaza al **Tablero General** de Power BI: la venta de la empresa con sus variaciones contra el
año anterior, el mes anterior y las metas, y su evolución día por día.

> Estado al **18/11/2026** · El traspaso técnico completo está en [`STATUS.md`](STATUS.md).
> Arquitectura y procedimiento (iguales al Tablero Gerencial) en [`PROJECT.md`](PROJECT.md).

---

## Qué muestra

| Bloque | Qué tiene |
|---|---|
| **Lectura rápida** | Venta neta del período, unidades, tickets y ticket promedio, con la variación contra el año anterior y el día de ayer |
| **Matriz comparativa** | Cada métrica contra el año anterior (también "Históricas"), el mes anterior y las metas 1 y 3 |
| **Evolutivo diario** | Venta, unidades y tickets por día: paneles con su propia escala o índice comparado |
| Surtido, Tiendas, Datos maestros | Pantallas provisionales: se definen con el relevamiento del Power BI |

Filtros: fecha (calendario de días, meses o años, con atajos), origen y sucursales (varias a la vez, con buscador),
canal y responsable. Tema claro y oscuro con vidrio estilo Apple, versión celular, carteles «i» con explicaciones.

## Estado

| Parte | Estado |
|---|---|
| 🟢 **Front del Dashboard** | Terminado contra el servidor de prueba (datos inventados) |
| 🟡 **Relevamiento del Power BI y contrato de datos** | Por empezar |
| ⚪ **API real, preproducción, producción, alta en el Data Hub** | Pendiente |

## Cómo funciona

```
Sistemas → ETL → Data Warehouse (SQL Server) → API Node/Express (Docker) → navegador (HTML + JS plano)
```

Mismo esquema que el Tablero Gerencial: la API guarda cada respuesta y nunca hace esperar al Data Warehouse, el
front no calcula (da formato y dibuja) y producción y preproducción corren en contenedores separados.

## Estructura

```
├── README.md          esta página
├── STATUS.md          traspaso técnico: en qué quedamos, qué sigue, decisiones y trampas
├── CLAUDE.md          contexto para trabajar con Claude Code
├── PROJECT.md         arquitectura y procedimiento (común a todos los tableros)
├── cod/
│   ├── api/
│   │   ├── public/    el tablero (index.html) y el logo
│   │   └── dev/       servidor de prueba con datos inventados (mock.js) y el contrato de la API
│   └── maquetas/      diseño original de Claude Design
├── doc/               contrato de datos, consultas al DW y cómo funciona (a completar)
├── img/               logos de origen
└── inf/               exports de Power BI y Excel de referencia (no se sube)
```

## Para trabajar en la PC

```bash
node cod/api/dev/mock.js cod/api/public 3999    # tablero con datos inventados en http://localhost:3999
node cod/api/dev/armar-demo.js                   # demo/Tablero_General_demo.html: se abre con doble clic, para mostrar
```

Las credenciales del Data Warehouse van a vivir solo en el `.env` del servidor: **nunca** se suben al repositorio.

---

Área de BI · FarmaPlus
