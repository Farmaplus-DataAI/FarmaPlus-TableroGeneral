// De donde sale la venta del tablero.
// ES EL UNICO LUGAR DONDE HAY NOMBRES DE TABLAS Y COLUMNAS.
//
// Tablero General (30/11/2026): copia de cod/api/src/fuentes.js del Tablero Gerencial, que
// ya esta validado contra el DW. Las consultas del Power BI del Tablero 13 NO se usan: se
// migraron a estas tablas y vistas de la capa gold. Agregados del General al final
// (RECETAS, KIOSCO). Los comentarios con fecha de abajo son historia del Gerencial.
//
// Las cuatro tablas son las que en Power BI iban anexadas una debajo de otra.
// Ninguna se pisa con otra: cada una trae su propio origen (verificado el
// 18-09-2026). Se leen las tablas y no sus vistas VW_*, porque las vistas son
// esta misma tabla filtrada a los ultimos 3 meses y el tablero necesita años.
//
//   gold.FACT_Ventas_CCI            Plex (desde 2019) y Bauza (desde 2025) · 101 M filas
//   gold.FACT_Lider_CCI             Lider, desde feb-2024 · 13,5 M filas
//   gold.FACT_Lider_Domicilios_CCI  Lider a domicilio, desde mar-2025 · 50 mil filas
//   gold.FACT_EstiloSalud_CCI       Estilo Salud, mar-2024 a jun-2025 (no tiene mas datos)
//
// Columnas verificadas con `npm run test-conexion`.
const COMUNES = {
  fecha: 'Fecha',
  origen: 'Origen',
  sucursal: 'ID_Farmacia',
  region: 'Origen',            // texto chico debajo de la sucursal en el ranking
  canal: 'Canal',
  linea: null,                 // unidad de negocio: ninguna fuente la trae todavia
  ticket: 'Ticket',
  tipo: 'Tipo',                // 'NC' = nota de credito, no cuenta como ticket
  unidades: 'Unidades',
  venta: 'Venta_Neta',
  cobertura: 'Cobertura_Linea', // importe que cubre la obra social. 0 = sin OS
  producto: 'ID_Producto',     // solo diagnosticos (ceros-nc.js, quincena-pbi.js): el tablero no los lee
  codBarras: 'Cod_Barras',
  bruta: 'Venta_Bruta'
};

const FUENTES = [
  { nombre: 'gold.FACT_Ventas_CCI', columnas: { ...COMUNES } },
  { nombre: 'gold.FACT_Lider_CCI', columnas: { ...COMUNES } },
  { nombre: 'gold.FACT_Lider_Domicilios_CCI', columnas: { ...COMUNES } },
  // Estilo Salud no tiene Cod_Barras (test-conexion en el servidor, 30/11). El tablero no lo usa.
  { nombre: 'gold.FACT_EstiloSalud_CCI', columnas: { ...COMUNES, codBarras: null } }
];

// Solo se convierte lo imprescindible. Convertir todo costaba 2 segundos por
// consulta, pero estas cuatro no se pueden dejar como vienen:
//   fecha    alguna tabla podria traerla con hora
//   sucursal es numero y se compara contra el filtro, que es texto
//   linea    todavia no existe en ninguna fuente, necesita un tipo
//   ticket   en una tabla es numero y en otra texto. Al unirlas, SQL convierte
//            todo a numero y los tickets de Bauza (18 digitos) no entran
// Farmacias administrativas (03/12/2026, como el Gerencial desde el 02/12): venta administrativa, no de
// mostrador. Se sacan de toda la venta (base()) y de las recetas. Cambiar la lista obliga a subir el
// FORMATO de memoria.js y de recetas.js (las copias en disco se descartan y se rearman).
const EXCLUIDAS = ['1', '3885'];
const fuera = col => EXCLUIDAS.length ? ` AND ${col} NOT IN (${EXCLUIDAS.map(x => `'${x}'`).join(',')})` : '';

const CAMPOS = [
  ['fecha', 'Fecha', 'date'],
  ['origen', 'Origen', null],
  ['sucursal', 'Sucursal', 'nvarchar(100)'],
  ['region', 'Region', null],
  ['canal', 'Canal', null],
  ['linea', 'Linea', 'nvarchar(100)'],
  ['ticket', 'Ticket', 'varchar(50)'],
  ['tipo', 'Tipo', null],
  ['unidades', 'Unidades', null],
  ['venta', 'Venta', null],
  ['cobertura', 'Cobertura', null]
];

// Venta de las cuatro tablas, solo en los rangos de fecha pedidos.
// rangos = [['d0', 'd1'], ...] nombres de parametros; cada rango es [d0, d1).
// El filtro de fecha va dentro de cada tabla para no leerla entera.
// extra = campos de mas, con el mismo formato que CAMPOS (lo usa unidades(): el producto).
// antes = filtros que van tambien dentro de cada tabla, sobre la columna original (05/11: con
// una farmacia, unidades() tardaba 92 s porque filtraba despues de unir):
//   ids    sucursales (solo numeros)
//   sinOS  true = solo lineas sin cobertura de obra social
function base(rangos, extra = [], antes = {}) {
  const { ids, sinOS } = antes;
  return FUENTES.map(f => {
    const c = f.columnas;
    const cols = [...CAMPOS, ...extra].map(([k, alias, tipo]) => {
      const expr = c[k] ?? 'NULL';
      return tipo ? `CAST(${expr} AS ${tipo}) AS ${alias}` : `${expr} AS ${alias}`;
    }).join(', ');
    const donde = rangos.map(([a, b]) => `(${c.fecha} >= @${a} AND ${c.fecha} < @${b})`).join(' OR ');
    const suc = ids && ids.length ? ` AND ${c.sucursal} IN (${ids.map(x => `'${x}'`).join(',')})` : '';
    const os = sinOS && c.cobertura ? ` AND ISNULL(${c.cobertura}, 0) = 0` : '';
    return `SELECT ${cols} FROM ${f.nombre} WHERE (${donde})${suc}${os}${fuera(c.sucursal)}`;
  }).join('\n        UNION ALL\n        ');
}

// Filtros del header. Parametro NULL = "Todas".
// Obras sociales: "con" = toda la venta, "sin" = solo lineas sin cobertura.
// Tipo de farmacia (Historica / Nueva / Sin Tipo): la venta no lo trae, sale de
// DIMENSION. ventas.js arma la lista de sucursales de ese tipo como texto
// ",1,2,3," (@tipoSi) o, para "Sin Tipo", la de las que si tienen tipo (@tipoNo).
// CHARINDEX funciona en cualquier version de SQL Server.
// Origen y sucursal aceptan varios valores (16/10): llegan como ",Plex,Lider," y
// se buscan con CHARINDEX, igual que el tipo.
const FILTROS = `(@origen IS NULL OR CHARINDEX(N',' + b.Origen + N',', @origen) > 0)
        AND (@sucursal IS NULL OR CHARINDEX(N',' + b.Sucursal + N',', @sucursal) > 0)
        AND (@canal IS NULL OR b.Canal = @canal)
        AND (@os = 'con' OR ISNULL(b.Cobertura, 0) = 0)
        AND (@tipoSi IS NULL OR CHARINDEX(N',' + b.Sucursal + N',', @tipoSi) > 0)
        AND (@tipoNo IS NULL OR CHARINDEX(N',' + b.Sucursal + N',', @tipoNo) = 0)`;

// Las consultas agrupan siempre por Origen y las partes se suman en JS.
// Asi cada sistema cuenta sus tickets por separado, que es lo correcto porque
// cada uno numera los suyos, y se evita armar una clave de texto por fila
// (costaba mas de un segundo por consulta).
const AGREGADOS = `SUM(b.Unidades) AS unidades,
        SUM(b.Venta) AS venta,
        COUNT(DISTINCT CASE WHEN ISNULL(b.Tipo, '') <> 'NC' THEN b.Ticket END) AS tickets`;

// De donde salen los nombres de las farmacias. Es la venta diaria ya agregada
// del DW (141 mil filas, responde al instante) y es la unica fuente que hoy
// tiene el nombre y la clasificacion Historica / Nueva de cada sucursal.
const DIMENSION = {
  nombre: 'gold.FACT_Venta_Diaria_CCI',
  columnas: { sucursal: 'ID_Farmacia', farmacia: 'Farmacia', tipo: 'Tipo', fecha: 'Fecha' }
};

// Maestro de productos (03/11, version final del area comercial): de aca sale el grafico
// de unidad de negocio, con el desglose Unidad de negocio > Clase (05/11: Categoria se saco
// por pedido de la gerencia; la columna queda anotada). Se cruza con la venta por
// ID_Producto. Los productos que no estan van como "NO CATEGORIZADO".
// 06/11: migrado al maestro de productos unificado (MDP) de Joshe, DW.VW_TR_MaestroProductos_Prep:
// mismas columnas, un renglon por producto (133.930), 61 clases (5 en mas de una unidad de
// negocio). Es 2-4 veces mas lento que la vista anterior (mes sin filtros 3,9 -> 14,8 s), pero
// el tablero lee de la memoria de unidad de negocio. Se usa Unidad_de_Negocio (UN_Agrupada
// solo pasa lo no categorizado a VARIOS). MAESTRO=vista vuelve a la vista anterior; al cambiar,
// la memoria de unidad de negocio se rearma sola (memoria-udn.js anota de que maestro salio).
const MAESTROS = {
  vista: {
    nombre: 'COMERCIAL.[VW_Dim_MaestroProductos_2.1]',
    columnas: { producto: 'ID_Producto', udn: 'Unidad_de_Negocio', clase: 'Clase', categoria: 'Categoria' }
  },
  mdp: {
    nombre: 'DW.VW_TR_MaestroProductos_Prep',
    columnas: { producto: 'ID_Producto', udn: 'Unidad_de_Negocio', clase: 'Clase', categoria: 'Categoria' }
  }
};
const MAESTRO = MAESTROS[process.env.MAESTRO] || MAESTROS.mdp;

// Clase agrupada (10/12), para Cumplimiento: el presupuesto viene por clase agrupada de gold
// (J0101, J111 Resto Farma, J2111 Perfumeria...). Se lee la equivalencia unidad|clase del maestro
// (los mismos nombres que guarda la memoria de unidad de negocio) -> ID_Clase_Agrupada, con la
// cantidad de productos (cuando una clase cae en dos agrupadas, gana la de mas productos).
const CLASE_AGRUPADA = {
  nombre: 'DW.VW_TR_MaestroProductos_Prep',
  columnas: { udn: 'Unidad_de_Negocio', clase: 'Clase', id: 'ID_Clase_Agrupada' }
};

// Zonal de cada farmacia (06/11): un renglon por farmacia (169). ID_Zonal + Responsable (el
// nombre de la zonal; "Sin asignar" es una zonal mas). Se une a la venta por ID_Farmacia.
const ZONAL = {
  nombre: 'comercial.VW_Dim_Farmacia',
  columnas: { sucursal: 'ID_Farmacia', zonal: 'ID_Zonal', responsable: 'Responsable' }
};

// Vista nueva de Joshe (30/10): Lider + Lider Domicilios ya anexadas. El tablero no la
// usa: comparada con vista-lider.js da identica a las dos tablas de Lider de FUENTES.
const VISTA_LIDER = 'gold.VW_Tablero_Comando_Lider_Detalle';

// ── Agregados del Tablero General ─────────────────────────────────────────
// Recetas (pantalla Mes a mes). En el Power BI salian de FACT_TH_RECETA_167; en el DW estan
// en DW.TH_Recetas (Ignacio, 30/11): una fila por LINEA de receta (Renglon), ~12,8 M filas.
// OJO: tiene datos personales de pacientes (AfilNombre, AfilNumero...): nunca SELECT *.
// Regla (01/12): recetas distintas por Sucursal + IDReceta sin NC (Tipo FV, TF y RM cuentan), por FechaDispensacion.
const RECETAS = {
  nombre: 'DW.TH_Recetas',
  columnas: { origen: 'Origen', sucursal: 'Sucursal', receta: 'IDReceta', fecha: 'FechaDispensacion', unidades: 'Cantidad', tipo: 'Tipo' },
  // Origenes que tiene la tabla: si el filtro de origen no incluye ninguno, recetas = null.
  origenes: ['Plex']
};

// Columnas del maestro (MDP) que usa el General ademas de unidad de negocio y clase
// (verificadas en el DW el 30/11).
const MAESTRO_EXTRA = { descripcion: 'DESCRIPCION', laboratorio: 'Laboratorio', marca: 'Marca' };

// Cluster de cada farmacia: comercial.VW_Dim_Farmacia.cluster (char; vacio en las administrativas).
const CLUSTER = { columna: 'cluster' };

// Maestro de farmacias para Info farmacias (03/12): la misma vista que ZONAL, un renglon por farmacia
// (170). Columnas vistas con diag/columnas-farmacias.js: Tipo Historica/Nueva/Bauza/Estilo Salud/
// Ecommerce (25 nulos), Origen Plex/Lider/Bauza (es el de la farmacia: puede no coincidir con el de la
// linea de venta), Piloto solo "No Piloto" o nulo, cluster A-E (102 nulos). Tambien tiene Visible,
// Latitud y Longitud (para Geolocalizacion, si entra).
const FARMACIA_INFO = {
  nombre: ZONAL.nombre,
  columnas: { sucursal: 'ID_Farmacia', nombre: 'Farmacia', tipo: 'Tipo', origen: 'Origen', piloto: 'Piloto', cluster: CLUSTER.columna }
};

// S/K (sin kiosco) = sin esta unidad de negocio del maestro (DAX "Venta Unidades_S/K"; texto
// verificado en el MDP el 30/11). SOLO AFECTA A LAS UNIDADES: nunca a la venta ni a los tickets
// (Ignacio, 01/12). Regla de origen (DAX "Venta Unidades_ReglaOrigen", la de la tarjeta del Power
// BI): solo los origenes de `origenes` van sin kiosco; Lider (y el resto) muestran sus unidades
// con kiosco.
const KIOSCO = { udn: 'ALIMENTOS Y BEBIDAS', origenes: ['Plex'] };

// Log de cargas del DW (21/12, el mismo que usa el Gerencial desde el 10/12, propuesto por Joshe): una
// fila por paso de cada carga, fechas en UTC. Una carga: Grupo 3 (0, 6, 12 y 18 h de Argentina) y a
// la media hora la capa Gold (5 pasos); el ultimo carga FACT_Ventas_CCI. Su FIN con grupo
// "Grupo 3 - Gold" ("Finalizado OK. ...") = la carga termino. Si el Grupo 3 falla, Gold se posterga
// (SKIP) y no hay FIN. Lo lee cargas.js (una fila cada 5 min).
const LOG_CARGAS = {
  nombre: 'Audit.etl_log_ejecucion',
  columnas: { id: 'log_id', proceso: 'proceso_nombre', grupo: 'grupo', estado: 'estado', fecha: 'fecha_registro', mensaje: 'resultado_mensaje' },
  fin: { proceso: 'gold.USP_Cargar_Fact_Ventas_CCI_Incremental', grupo: 'Grupo 3 - Gold', estado: 'FIN', mensaje: 'Finalizado OK%' }
};

module.exports = { LOG_CARGAS, FUENTES, DIMENSION, ZONAL, MAESTRO, MAESTROS, CLASE_AGRUPADA, VISTA_LIDER, RECETAS, MAESTRO_EXTRA, CLUSTER, FARMACIA_INFO, KIOSCO, EXCLUIDAS, fuera, base, FILTROS, AGREGADOS };
