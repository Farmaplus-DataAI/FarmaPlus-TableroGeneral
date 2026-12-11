# Convierte el Excel de objetivos (Presupuesto, hoja «Base») en un archivo chico para el tablero
# (10/12/2026). Se corre en la PC; el resultado se copia al volumen de datos del servidor (ver
# Deploy en el vault). NO se sube al repo: tiene metas reales.
#
#   Uso:  python -I cod/api/dev/convertir-objetivos.py "inf/Presupuesto Ene-Abr.xlsx" [salida]
#         salida por defecto: inf/objetivos.json.gz   (requiere openpyxl)
#
# Hace lo mismo que el codigo M del Power BI, salvo agrupar unidades de negocio y clases (eso ya
# lo hace la capa gold; el cruce de nombres lo revisa diag/cruce-objetivos.js):
#   1. traduce los codigos viejos de farmacia (Doka / Lider) a los de Plex;
#   2. saca las farmacias excluidas y las filas sin farmacia;
#   3. convierte los importes escritos como texto («$ 1.234,56», «-», «$ 0,00», vacio);
#   4. suma las filas repetidas (misma fecha, farmacia, unidad de negocio y clase; ej. J611).
# Imprime conteos y motivos de descarte, NINGUN importe.
import sys, os, re, json, gzip, datetime, collections
import openpyxl

FORMATO = 1

# Paso 1 del M: codigo del Excel -> codigo de Plex.
EQUIVALENCIAS = {
    '90000': '1715', '10000': '1716', '30000': '1717', '70000': '1718', '20000': '3864', '50000': '3862',
    '60000': '3865', '80000': '3863', '140000': '3861', '100000': '3860',
    '72': '3887', '75': '3888', '3868': '3883', '84': '3889', '76': '3890', '63': '3891', '83': '3892',
    '70': '3897', '86': '3896', '61': '3893', '71': '3894', '68': '3895', '82': '3898', '62': '3899',
    '65': '3900', '66': '3903', '80': '3904', '79': '3905', '64': '3902', '78': '3908', '81': '3909',
    '69': '3910', '77': '3911', '74': '3907',
}
# Paso 4 del M (se aplica DESPUES de traducir, como en el Power BI).
EXCLUIDAS = {'41', '57', 'E33', 'E259', 'E59', 'E2', 'E2723', 'EM2', 'E1'}

# Columnas de metas, en el orden en que se guardan. Meta 1 = Ppto, Meta 2 = Meta 2, Meta 3 = Acel 1.
METAS = [(' Ppto Un', 'm1u'), (' Ppto $', 'm1v'), (' Meta 2 Un', 'm2u'), (' Meta 2 $', 'm2v'), (' Acel 1 Un', 'm3u'), (' Acel 1 $', 'm3v')]


def texto(v):
    """Texto limpio o None (el Excel trae espacios duros y celdas con solo espacios)."""
    if v is None:
        return None
    s = str(v).replace('\xa0', ' ').strip()
    return s or None


def numero(v, cuenta):
    """Importe del Excel -> float, 0 o None (sin dato)."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).replace('\xa0', ' ').replace('$', '').replace(' ', '')
    cuenta['texto'] += 1
    if s == '':
        return None
    if s == '-':
        return 0.0
    if re.fullmatch(r'-?[\d.]*,?\d*', s) or re.fullmatch(r'\(?[\d.]+,?\d*\)?', s):
        neg = s.startswith('(') or s.startswith('-')
        s = s.strip('()-').replace('.', '').replace(',', '.')
        try:
            x = float(s)
            return -x if neg else x
        except ValueError:
            pass
    cuenta['ilegible'] += 1
    return None


def main():
    if len(sys.argv) < 2:
        sys.exit('Uso: python -I convertir-objetivos.py <excel> [salida]')
    entrada = sys.argv[1]
    salida = sys.argv[2] if len(sys.argv) > 2 else os.path.join('inf', 'objetivos.json.gz')
    wb = openpyxl.load_workbook(entrada, read_only=True, data_only=True)
    ws = wb['Base']
    filas_xl = ws.iter_rows(values_only=True)
    cab = [str(c) if c is not None else '' for c in next(filas_xl)]
    ix = {c: i for i, c in enumerate(cab)}
    faltan = [c for c in ['Fecha', 'Cod_Farm_Plex', 'ID UN', 'UNIDAD DE NEGOCIO', 'ID CLASE', 'CLASE'] + [m for m, _ in METAS] if c not in ix]
    if faltan:
        sys.exit(f'Faltan columnas en la hoja Base: {faltan}')

    cuenta = collections.Counter()
    descartes = collections.Counter()
    traducidas = collections.Counter()
    clases = {}          # (idUn, idClase) -> [idUn, unidad, idClase, clase]
    acum = {}            # (fecha, farm, idUn, idClase) -> [6 metas]
    for r in filas_xl:
        if all(v is None for v in r):
            continue
        cuenta['leidas'] += 1
        f = r[ix['Fecha']]
        if not isinstance(f, (datetime.datetime, datetime.date)):
            descartes['sin fecha'] += 1
            continue
        fecha = f.strftime('%Y-%m-%d')
        farm = texto(r[ix['Cod_Farm_Plex']])
        if farm is None or farm == 'None':
            descartes['sin farmacia'] += 1
            continue
        if farm.endswith('.0'):
            farm = farm[:-2]
        if farm in EQUIVALENCIAS:
            traducidas[f'{farm}->{EQUIVALENCIAS[farm]}'] += 1
            farm = EQUIVALENCIAS[farm]
        if farm in EXCLUIDAS:
            descartes[f'farmacia excluida {farm}'] += 1
            continue
        id_un, un = texto(r[ix['ID UN']]), texto(r[ix['UNIDAD DE NEGOCIO']])
        id_cl, cl = texto(r[ix['ID CLASE']]), texto(r[ix['CLASE']])
        metas = [numero(r[ix[m]], cuenta) for m, _ in METAS]
        if all(m is None for m in metas):
            descartes['sin ninguna meta'] += 1
            continue
        clave = (fecha, farm, id_un or '', id_cl or '')
        if id_un or id_cl:
            clases.setdefault((id_un or '', id_cl or ''), [id_un, un, id_cl, cl])
        if clave in acum:
            cuenta['repetidas sumadas'] += 1
            a = acum[clave]
            for i, m in enumerate(metas):
                if m is not None:
                    a[i] = (a[i] or 0) + m
        else:
            acum[clave] = metas

    lista_clases = sorted(clases.values(), key=lambda x: (x[0] or '', x[2] or ''))
    pos = {(c[0] or '', c[2] or ''): i for i, c in enumerate(lista_clases)}
    filas = []
    for (fecha, farm, id_un, id_cl), m in sorted(acum.items()):
        k = pos.get((id_un, id_cl), -1)
        filas.append([fecha, farm, k] + [None if x is None else round(x, 2) for x in m])
    fechas = sorted({x[0] for x in filas})
    salida_obj = {
        'formato': FORMATO,
        'generado': datetime.datetime.now().isoformat(timespec='seconds'),
        'archivo': os.path.basename(entrada),
        'desde': fechas[0] if fechas else None,
        'hasta': fechas[-1] if fechas else None,
        'metas': [k for _, k in METAS],
        'clases': lista_clases,            # [idUn, unidad, idClase, clase]; fila con -1 = sin unidad ni clase (total)
        'filas': filas,                    # [fecha, farmacia, clase(-1 = total), m1u, m1v, m2u, m2v, m3u, m3v]
    }
    os.makedirs(os.path.dirname(salida) or '.', exist_ok=True)
    with gzip.open(salida, 'wt', encoding='utf-8') as fh:
        json.dump(salida_obj, fh, ensure_ascii=False, separators=(',', ':'))

    print(f'Leidas: {cuenta["leidas"]:,} filas de «Base»'.replace(',', '.'))
    print(f'Guardadas: {len(filas):,} filas ({fechas[0] if fechas else "-"} a {fechas[-1] if fechas else "-"}), '
          f'{len({x[1] for x in filas})} farmacias, {len(lista_clases)} pares unidad/clase'.replace(',', '.'))
    print(f'Repetidas sumadas: {cuenta["repetidas sumadas"]:,}'.replace(',', '.'))
    print(f'Importes escritos como texto convertidos: {cuenta["texto"]:,} (ilegibles: {cuenta["ilegible"]})'.replace(',', '.'))
    print('Codigos traducidos:', ', '.join(f'{k} ({v})' for k, v in sorted(traducidas.items())) or 'ninguno')
    print('Descartadas:', ', '.join(f'{k}: {v}' for k, v in sorted(descartes.items())) or 'ninguna')
    por_mes = collections.Counter(x[0][:7] for x in filas)
    con_clase = collections.Counter(x[0][:7] for x in filas if x[2] >= 0)
    print('Por mes (filas / con unidad o clase):')
    for m in sorted(por_mes):
        print(f'  {m}: {por_mes[m]} / {con_clase[m]}')
    print(f'Archivo: {salida} ({os.path.getsize(salida) / 1048576:.1f} MB)')


if __name__ == '__main__':
    main()
