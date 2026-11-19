# Tablero General FarmaPlus

Tablero web que reemplaza al Power BI "Tablero General": venta neta, unidades, tickets y ticket promedio, matriz de
variaciones (MMAA, MA, metas), evolutivo diario y, más adelante, surtido, tiendas y datos maestros.

**Antes de hacer nada, leé `STATUS.md` completo.** Es el traspaso técnico: en qué quedamos, qué sigue, decisiones
cerradas y trampas conocidas. La arquitectura y el procedimiento están en `PROJECT.md` (igual al Tablero Gerencial).

## Cómo trabaja Ignacio

- Español de Argentina. Respuestas breves.
- **Un paso por vez.** No pasar al siguiente sin cerrar el anterior.
- **Explicar qué se va a hacer y por qué antes de hacerlo.** Si falta información, preguntar en vez de suponer.
- Nunca pedir ni aceptar credenciales en el chat.

## Git

Repo privado del área: `Farmaplus-DataAI/FarmaPlus-TableroGeneral` (desde el 19/11). Rama de trabajo: `main`.
El commit y el push los hace Ignacio: dejarle los comandos listos.
**Commit + `git push` una sola vez, al terminar el día de trabajo**, y anotar el día en `STATUS.md` §6 y en Notion.
Al empezar una sesión: `git pull`.

## Límites

El servidor (`172.30.40.67`) y el Data Warehouse (`192.168.0.168`) están en la **red interna de FarmaPlus**.

- Desde una sesión en la nube se puede editar código, pero no correr la API contra datos reales.
- En una sesión local (PC de Ignacio) igual: **preguntar antes** de correr algo contra el servidor o el DW, y nunca
  probar en producción.
- Los comandos del servidor (`scp`, `docker`) los corre Ignacio y pega la salida.

## Dónde está cada cosa

| Qué | Dónde |
|---|---|
| Frontend (un solo HTML, sin librerías ni build) | `cod/api/public/index.html` |
| Servidor de prueba con datos inventados + **contrato de la API** (comentario del principio) | `cod/api/dev/mock.js` |
| Datos inventados (los comparten el mock y el demo) | `cod/api/dev/datos-mock.js` |
| Archivo de demostración para mostrar el diseño (`node cod/api/dev/armar-demo.js`) | `demo/Tablero_General_demo.html` |
| Nombres de tablas y columnas del DW | `cod/api/src/fuentes.js` — **único lugar** (todavía no existe) |
| Qué dato necesita cada bloque del tablero | `doc/01_Contrato_Datos.md` (a armar con el relevamiento del Power BI) |
| Maqueta original de Claude Design (no se toca) | `cod/maquetas/` |
| Arquitectura y procedimiento | `PROJECT.md` |
| Referencia de todo lo que se replica | Tablero Gerencial: `../Dashboard/FarmaPlus-TableroGerencial/` |

## Probar en la PC

```
node cod/api/dev/mock.js cod/api/public 3999      → http://localhost:3999
```

Nunca abrir `index.html` con doble clic: sin el servidor no llega a la API ("Failed to fetch").

## Bitácora

Notion, en **BI / Base → "Tablero General"** (a crear), con el mismo formato que la del Gerencial: lo más reciente
arriba, solo los días trabajados.
