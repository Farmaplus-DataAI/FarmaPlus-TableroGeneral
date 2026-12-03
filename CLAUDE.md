# Tablero General FarmaPlus

Migración a web del Power BI «Tablero General» (T13 Comando): venta, unidades, tickets y ticket promedio contra el año anterior, el mes anterior y las metas, más cumplimiento, benchmark de tiendas y producto y laboratorio. Misma arquitectura que el Tablero Gerencial.

## Documentación: vault de Obsidian

Toda la documentación técnica vive en el vault, **no en este repo**:

`C:\Users\iglucero\OneDrive - FARMAPLUS\Power BI - Documentos\7 Tableros Web\FarmaPlus-TablerosObsidian`

**Al empezar, leer solo esto, en orden:**
1. `Cómo usar este vault.md`
2. `Tableros/Tablero General/Tablero General.md` (índice)
3. `Tableros/Tablero General/General - Estado actual.md`

Después, solo las notas que la tarea necesite, siguiendo los enlaces. **No leer carpetas enteras.** Al cerrar el día, seguir `Procesos/Documentación diaria.md`.

**Escribir solo en `Tableros/Tablero General/`.** Las notas compartidas (Datos, Infraestructura, Procesos, Personas) y las de otros tableros se enlazan, no se tocan: para cambiar o agregar algo ahí, preguntarle antes a Ignacio.

Si el vault o el repo no están en esas rutas, **preguntarle a Ignacio la ruta actual** (las carpetas se reorganizaron el 02/12/2026 y pueden volver a cambiar). Repo: `7 Tableros Web\2. Tablero General\FarmaPlus-TableroGeneral`.

## Reglas (resumen; detalle en `Procesos/Forma de trabajo con Ignacio.md`)

- Español de Argentina. Respuestas breves. **Un paso por vez.**
- **Explicar qué se va a hacer y por qué antes de hacerlo**, y esperar el ok. Si falta información, preguntar.
- **Nunca pedir ni aceptar credenciales en el chat.** Solo en el `.env` del servidor.
- Preguntar antes de correr algo contra el servidor (`172.30.40.67`) o el DW (`192.168.0.168`). **Nunca probar en producción (3007).** Los comandos del servidor los corre Ignacio y pega la salida; los locales de rutina, Claude.
- `DW.TH_Recetas` tiene datos personales de pacientes: **nunca `SELECT *`**, solo conteos.
- Ningún número real en el mock, el demo ni el repo.
- **Backup** antes de cada cambio en `../Backup/<AAAA-MM-DD>_antes-<cambio>/`.
- `git pull` al empezar. **Commit + `git push origin main` una sola vez, al terminar el día** (los corre Ignacio: dejarle los comandos). Nunca commitear `.env`, `.pptx`, `inf/` ni datos.
- Notion: PROYECTO WEB → Tableros → «TABLERO - GENERAL» (resumen corto y tareas).

## Dónde está cada cosa en el código

| Qué | Dónde |
|---|---|
| Tablas y columnas del DW (**único lugar**) | `cod/api/src/fuentes.js` |
| Fechas, farmacias, zonales · memorias | `cod/api/src/ventas.js` · `memoria.js`, `recetas.js` |
| Rutas, estado y precalentado · pantallas | `cod/api/src/index.js` · `dashboard.js`, `mensual.js` |
| Front (un solo HTML, sin librerías) | `cod/api/public/index.html` |
| Diagnósticos de solo lectura | `cod/api/diag/` |
| Mock + **contrato de la API** (comentario del principio) | `cod/api/dev/mock.js`, datos en `datos-mock.js` (`.claude/launch.json`: puertos 3999 y 3998) |
| Demo para mostrar el diseño | `node cod/api/dev/armar-demo.js` → `demo/` (no se sube) |
| Script del servidor | `cod/servidor/promover.sh` |
| Maqueta original (no se toca) | `cod/maquetas/` |

Probar en la PC: `node cod/api/dev/mock.js cod/api/public 3999` → `http://localhost:3999`. Nunca abrir `index.html` con doble clic.
