#!/usr/bin/env bash
# Pasa la version probada en preproduccion (api-pre, 3008) a produccion (api, 3007).
#
# Va en la raiz del proyecto en el servidor:
#   ~/FarmaPlus-TableroGeneral/
#   ├── api/          produccion (3007)
#   ├── api-pre/      preproduccion (3008)
#   ├── promover.sh   este archivo
#   └── respaldos/    copia de api antes de cada promocion
#
# Uso:  cd ~/FarmaPlus-TableroGeneral && ./promover.sh
#
# Copia SOLO el codigo. Nunca el .env (cada carpeta tiene el suyo: puerto, entorno)
# ni los datos guardados (cada entorno tiene su volumen de Docker).
#
# Volver atras: copiar los archivos de respaldos/api_<fecha>/ a api/ y correr
#   cd api && docker compose up -d --build
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")" && pwd)"
PRE="$RAIZ/api-pre"
PROD="$RAIZ/api"
RESPALDOS="$RAIZ/respaldos"
GUARDAR=5  # respaldos que se conservan

ARCHIVOS="package.json package-lock.json Dockerfile docker-compose.yml .dockerignore"
CARPETAS="src diag dev public"

for d in "$PRE" "$PROD"; do
  [ -d "$d" ] || { echo "No existe $d"; exit 1; }
done
# Si el .env de produccion tuviera SUFIJO, se levantaria con los nombres de preproduccion.
if grep -qE '^\s*(SUFIJO|ENTORNO)=' "$PROD/.env" 2>/dev/null; then
  echo "El .env de api tiene SUFIJO o ENTORNO: eso es solo para api-pre. Corregilo antes de promover."
  exit 1
fi

echo "Diferencias entre api-pre y api (solo codigo):"
HAY=0
for x in $ARCHIVOS $CARPETAS; do
  if [ -e "$PRE/$x" ]; then
    diff -rq "$PRE/$x" "$PROD/$x" 2>/dev/null || HAY=1
  fi
done
if [ "$HAY" = 0 ]; then
  echo "  (ninguna) api ya tiene lo mismo que api-pre. No se hace nada."
  exit 0
fi

HORA=$(date +%H)
case "$HORA" in
  01|07|13|19) echo; echo "Atencion: son las $HORA h, horario de carga del DW. Conviene esperar a que termine." ;;
esac

echo
read -r -p "¿Promover api-pre a produccion? (s/n) " R
[ "$R" = "s" ] || { echo "Cancelado."; exit 0; }

# 1. Respaldo de produccion tal como esta (sin .env ni node_modules)
DESTINO="$RESPALDOS/api_$(date +%Y%m%d_%H%M%S)"
mkdir -p "$DESTINO"
for x in $ARCHIVOS $CARPETAS; do
  [ -e "$PROD/$x" ] && cp -a "$PROD/$x" "$DESTINO/"
done
echo "Respaldo: $DESTINO"
# Se conservan los ultimos $GUARDAR
ls -1d "$RESPALDOS"/api_* 2>/dev/null | sort | head -n -"$GUARDAR" | xargs -r rm -rf

# 2. Codigo de api-pre a api
for x in $ARCHIVOS; do
  [ -e "$PRE/$x" ] && cp -a "$PRE/$x" "$PROD/$x"
done
rm -rf "$PROD/src" && cp -a "$PRE/src" "$PROD/src"
rm -rf "$PROD/diag" && cp -a "$PRE/diag" "$PROD/diag"
rm -rf "$PROD/dev" && cp -a "$PRE/dev" "$PROD/dev"
# public se copia por dentro (no se borra la carpeta): esta montada en el contenedor
# y, si se reemplazara, el contenedor seguiria viendo la vieja.
cp -a "$PRE/public/." "$PROD/public/"
chmod -R u+rwX,a+rX "$PROD/src" "$PROD/diag" "$PROD/dev" "$PROD/public"

# 3. Reconstruir y reemplazar el contenedor de produccion (los datos guardados quedan)
cd "$PROD"
docker compose up -d --build
echo
echo "Listo. Ver el arranque con:  cd $PROD && docker compose logs -f"
echo "(esperar 'Datos listos para ...'; Ctrl+C sale del log sin frenar nada)"
