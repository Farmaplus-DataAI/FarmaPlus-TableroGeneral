# Contrato de datos — Tablero General

> Qué dato muestra cada pantalla, de dónde sale en el DW y por qué endpoint llega (01/12/2026).
> Las **formas** exactas de cada respuesta están en el comentario del principio de `cod/api/dev/mock.js`.
> Los **nombres** de tablas y columnas están solo en `cod/api/src/fuentes.js`.
> Las consultas del Power BI del Tablero 13 **no se usan**: la lógica ya está migrada a la capa gold del DW
> (las mismas fuentes que el Tablero Gerencial).

## 1. Fuentes

| Dato | Fuente | Estado |
|---|---|---|
| Venta, unidades, tickets | `gold.FACT_Ventas_CCI` + `gold.FACT_Lider_CCI` + `gold.FACT_Lider_Domicilios_CCI` + `gold.FACT_EstiloSalud_CCI` (UNION ALL, fecha filtrada dentro de cada una) | ✅ validado en el Gerencial |
| Nombre y tipo de farmacia | `gold.FACT_Venta_Diaria_CCI` (+ `comercial.VW_Dim_Farmacia` para las que faltan) | ✅ Gerencial |
| Zonal (= Responsable) y cluster | `comercial.VW_Dim_Farmacia` (`Responsable`, `cluster`) | ✅ zonal en el Gerencial · cluster visto el 30/11 |
| Unidad de negocio, clase, descripción, laboratorio | `DW.VW_TR_MaestroProductos_Prep` (MDP), por `ID_Producto` | ✅ UN y clase en el Gerencial · descripción y laboratorio vistos el 30/11 |
| Recetas | `DW.TH_Recetas` (una fila por línea de receta; solo Plex, desde 2025) | ✅ visto el 30/11 · regla decidida el 01/12 |
| Objetivos (Meta 1 / 2 / 3) | Excel en SharePoint (no está en el DW) | ⏳ se ve al llegar a Cumplimiento |

## 2. Reglas de cálculo (para todas las pantallas)

| Medida | Regla |
|---|---|
| Venta | Suma de `Venta_Neta` |
| Unidades | Suma de `Unidades` |
| Tickets | Distintos por **día + farmacia + `Ticket`**, sin `Tipo = 'NC'` (el Power BI no separa por farmacia y en Líder cuenta de menos) |
| Ticket promedio | Venta ÷ tickets. Su variación: contra venta neta ÷ tickets **del mismo período anterior** (el BI mezclaba bruta, o venta actual ÷ tickets anteriores) |
| $ por unidad / unidades por ticket | Venta ÷ unidades / unidades ÷ tickets |
| S/K (sin kiosco) | Sin la unidad de negocio `ALIMENTOS Y BEBIDAS` del MDP. **Solo afecta a las unidades** (nunca a venta ni tickets). Regla de origen, como la tarjeta del Power BI: Plex sin kiosco, Líder y Bauza con kiosco. Interruptor en Dashboard y Cumplimiento (`sinKiosco=1`), prendido por defecto |
| Recetas | Distintas por `Sucursal` + `IDReceta`, sin NC; unidades = `Cantidad` restando NC; fecha `FechaDispensacion`. Cuentan FV (factura de venta), TF (ticket fiscal) y RM (recibo manual). **Solo totales**: el detalle de recetas va en el Tablero de Compras |
| MMAA | Mismo rango, un año antes: los mismos días (como el Gerencial) |
| MA | Mismo rango, un mes antes |
| Semana (#Week) | Mismo rango corrido 7 días (como el DAX; con un mes entero no es «la semana anterior»: a revisar) |
| Meta 1 / 2 / 3 | Ppto / Meta 2 / Acel 1 del Excel de objetivos |
| Variación % | `(actual ÷ anterior − 1) × 100`, un decimal. **`null` si no hay período anterior o la meta es 0** (el BI mostraba 0 %) |
| Sin descripción / sin laboratorio / sin categoría | «(sin descripción)» (536 productos) / «SIN LABORATORIO» (19.034) / «NO CATEGORIZADO»: se muestran, no se esconden |
| Sin cluster | «Sin cluster» (102 farmacias, entre ellas las administrativas) |

Fuera del General: costos y margen, reglas comerciales, «Históricas», «Venta Unidades_ReglaOrigen».

## 3. Filtros (todos los endpoints de pantallas)

| Parámetro | Se aplica sobre | Notas |
|---|---|---|
| `desde`, `hasta` | `Fecha` de la venta · `FechaDispensacion` de recetas | El rango filtra todo el tablero |
| `origen` (varios, con coma) | `Origen` | Recetas solo tiene Plex: si el filtro no incluye Plex, recetas = `null` |
| `sucursal` (varios) | `ID_Farmacia` · `Sucursal` en recetas | ⚠️ Verificar que `TH_Recetas.Sucursal` sea el mismo código que `ID_Farmacia` |
| `canal` | `Canal` | Recetas no tiene canal: se ignora para recetas |
| `responsable` (zonal) | Se traduce a la lista de farmacias de esa zonal (como el Gerencial) | |
| `sinKiosco=1` | Dashboard, Cumplimiento | Saca `ALIMENTOS Y BEBIDAS` de las unidades (regla de origen) |
| `cluster` | Ranking | Por `VW_Dim_Farmacia.cluster` |

## 4. Pantallas

| Pantalla | Endpoint | Datos | Fuentes | Estado |
|---|---|---|---|---|
| Encabezado | `/api/estado`, `/api/filtros` | Estado del DW; listas de origen, sucursal, canal, zonal; último día cerrado | Venta diaria + Dim_Farmacia | `/api/estado` ✅ real · filtros: copiar del Gerencial |
| Dashboard | `/api/kpis` | Venta, unidades (S/K opcional), tickets, ticket prom. con MMAA, MA, Meta 1 y 3; evolutivo diario | Memoria de venta (día × farmacia × origen × canal) | ✅ Conectado (01/12). Metas = `null` hasta tener objetivos. «Históricas» sacada |
| Mes a mes | `/api/mensual` | Meses del año + YTD: venta, unidades S/K, tickets, recetas contra el año anterior | Memoria de venta + memoria de recetas | ✅ Conectado (02/12), a validar en pre |
| Cumplimiento | `/api/cumplimiento` | Árbol zonal › tienda › UN › clase contra Meta 1/2/3, S/K | Venta gold + Dim_Farmacia + MDP + objetivos | Al final (objetivos) |
| Ranking de tiendas | `/api/benchmark` | Por tienda: unidades, venta, ticket prom., $/u, u/ticket, cluster, var. semana/MA/MMAA/Meta 1; por clase | Venta gold + Dim_Farmacia + MDP | Listo para armar (Meta 1 = `null` hasta objetivos) |
| Info farmacias (Benchmark) | `/api/farmacias` | Una fila por farmacia: código, nombre, zonal, cluster, tipo, origen, piloto + unidades y venta del rango contra el año anterior | `comercial.VW_Dim_Farmacia` + memoria de venta | Prototipo (02/12). Listo para armar: todo está en el DW |
| Buscador de productos | `/api/productos?q=`, `/api/producto?id=` | Búsqueda por descripción; ventas del producto por tienda | MDP + venta gold | Listo para armar · ver §5 (rendimiento) |
| Productos | `/api/variaciones` | Top 20 caídas y crecimiento por producto contra el año anterior; variación por farmacia | Venta gold + MDP | Listo para armar · ver §5 |
| Laboratorio | `/api/laboratorios` | Ranking de laboratorios, variaciones y serie de 12 meses | Venta gold + MDP | Listo para armar · ver §5 |
| Categorías | `/api/categorias` | UN › clase, 12 meses, pesos y unidades | Venta gold + MDP | Copiar del Gerencial (memoria de unidad de negocio) |
| Data Hub | `/api/resumen` | Tarjeta del hub | = `/api/kpis` por defecto | Copiar del Gerencial |

## 5. A resolver al construir

- **Rendimiento por producto:** el Gerencial responde rápido porque guarda la venta agregada en memoria (por día y
  farmacia, y por unidad de negocio). Buscador, Productos y Laboratorio necesitan el **producto**: hay que decidir
  si se guarda una memoria por mes × farmacia × producto o se consulta al DW con caché.
- **Recetas:** confirmar que `Sucursal` = `ID_Farmacia` y validar un mes contra el Power BI.
- **Ventas administrativas** (CBA-FP ADM 3885, BS-ADM): se excluyen, como en el Gerencial.
- **Líder:** códigos viejos de farmacia y venta faltante en revisión con el equipo del DW (ver el doc de fuentes del Gerencial).
