# Tablero General FarmaPlus: API + tablero en un solo contenedor (misma base que el Gerencial).
# Construir y levantar: docker compose up -d --build
FROM node:20-alpine

# Hora de Argentina en los logs. Node trae sus propios datos de zonas horarias.
ENV TZ=America/Argentina/Buenos_Aires NODE_ENV=production

WORKDIR /app
COPY package.json package-lock.json ./
# npm a veces falla y termina "bien" igual (visto con proxies en el Gerencial): se verifica
# que las librerias carguen, asi una imagen rota corta la construccion y no llega a correr.
RUN npm ci --omit=dev && npm cache clean --force \
 && node -e "require('dotenv'); require('express'); require('mssql'); console.log('Dependencias OK')"
COPY src ./src
# Diagnosticos de solo lectura (02/12: antes en src/). Se corren con docker compose exec tablero-general npm run test-conexion
COPY diag ./diag
# Datos inventados: responden las pantallas que todavia no estan conectadas al DW (MOCK=1).
COPY dev/datos-mock.js ./dev/datos-mock.js
COPY public ./public
# El scp desde Windows deja archivos que solo puede leer su dueño: el usuario node tiene
# que poder leer todo.
RUN chmod -R a+rX /app/src /app/diag /app/dev /app/public

# Carpeta de la copia en disco de los datos (volumen en docker-compose).
RUN mkdir -p /app/datos && chown node:node /app/datos

# Sin root dentro del contenedor.
USER node
EXPOSE 3007

# /api/health no toca la base: dice si la API esta viva.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3007)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/index.js"]
