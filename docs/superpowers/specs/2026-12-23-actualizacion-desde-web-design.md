# Actualización (e instalación de la app) desde la propia web

Estado: **diseño aprobado, sin implementar** (2026-12-23).
Enfoque elegido: **1 — bajar el código oficial de GitHub sin git**, desde un botón de la web.

## Por qué

Las actualizaciones por `git pull` desde el instalador vienen fallando en la máquina
Fedora: `.git/index.lock` viejo, `cannot lock ref`, cambios locales en archivos que
el commit también toca, instalador ejecutado dos veces. El resultado es que el
servicio reinicia con el código anterior y la actualización no entra.

Se quiere que cualquier persona pueda actualizar (y dejar instaladas las
dependencias) desde la propia interfaz web, con un clic, sin terminal, sin `git`,
y que sirva en cualquier máquina (Fedora o Windows, clon git o carpeta copiada).

## Objetivo

- Botón **Actualizar** en la web (`http://127.0.0.1:8787`).
- La app se actualiza a la última versión de `main` del repo
  `https://github.com/TheAbsdag/whatsapp-doc-receiver` descargando el código
  oficial (`.tar.gz`), sin usar git para nada.
- Se conservan siempre `data/` (sesión de WhatsApp, documentos, logs, contactos)
  y `config.json` (impresora).
- Si cambian las dependencias, se ejecuta `npm install` antes de reiniciar.
- Al terminar, el servicio se reinicia solo y la página vuelve sola.

## Fuera de alcance

- Rollback automático a la versión anterior.
- Actualizaciones firmadas o incremental (delta/parches).
- Releases versionadas y auto-actualización programada sin clic.
- Instalar en una máquina que no tenga ya la app (no habría web que abrir):
  "instalar" aquí es instalar/actualizar los archivos y dependencias de la app.

## Enfoques considerados

1. **Web → tarball de GitHub `main`, sin git (elegido).** No depende de git ni de
   que la carpeta sea un clon; inmune a `index.lock` y a cambios locales.
2. **Web → `git fetch` + `reset --hard`.** Menos cambios, pero sigue dependiendo de
   git y de su estado; el problema de fondo no desaparece.
3. **Releases por tag.** Más ordenado para producción, pero obliga a publicar una
   release por cada cambio; ceremonia innecesaria para este proyecto.

## Diseño

### Fuente y detección de versión

- Última versión: `GET https://api.github.com/repos/TheAbsdag/whatsapp-doc-receiver/commits/main`
  (sha, fecha, mensaje). Opcional: `package.json` de `raw.githubusercontent.com`
  para mostrar la versión.
- Descarga: `https://codeload.github.com/TheAbsdag/whatsapp-doc-receiver/tar.gz/refs/heads/main`.
- La app guarda en `data/update.json` el `{ commit, date }` que instaló.
- `GET /api/update/status` → `{ version, installedCommit, latest: { commit, date, message } | null, available, error? }`.
  Si no hay `data/update.json` pero existe `.git`, se intenta leer el commit local
  de `HEAD`; si no, `installedCommit: null` y se ofrece actualizar.
- Si el commit remoto es igual al instalado → "Ya estás en la última".

### Endpoints (solo loopback, como el resto de la API)

- `GET /api/update/status` — consulta el estado remoto (cacheado unos minutos para
  no golpear GitHub cada 5 s).
- `POST /api/update` — aplica la actualización. Candado en memoria: una sola a la
  vez (si hay otra en curso → `409`). Responde `{ ok, commit, restarting }` y
  recién después reinicia el proceso/servicio.

### Procedimiento de actualización

1. Crear carpeta de trabajo dentro de `data/` (p. ej. `data/.update/`), limpiar
   restos de intentos anteriores.
2. Descargar el `.tar.gz` (HTTPS, `fetch` de Node) a `data/.update/archive.tar.gz`.
3. Extraer con el `tar` del sistema (`spawn`, sin shell): Linux GNU tar y Windows
   10+ `tar.exe` entienden `.tar.gz`. Extraer en `data/.update/src/`.
4. Determinar la carpeta raíz extraída (`whatsapp-doc-receiver-main/`).
5. Copiar sobre la carpeta de la app todo lo de la extracción **menos** `data/`,
   `node_modules/`, `config.json` y `.git`. Copia tipo overlay: no se borran
   archivos viejos que ya no estén en el repo (inofensivos).
6. Si `package.json` o `package-lock.json` cambiaron → `npm install --no-audit --no-fund`.
   Si falla, se reporta el error y **no** se reinicia.
7. Escribir `data/update.json` con el commit instalado.
8. Reiniciar:
   - Linux: `systemctl --user restart whatsapp-doc-receiver` (lanzado desacoplado
     después de responder al navegador).
   - Windows: `schtasks /End /TN whatsapp-doc-receiver` y luego `/Run` (desacoplado).
   - Si el proceso no está bajo el servicio (p. ej. `npm start` a mano), se avisa
     que hay que reiniciar manualmente.

### Interfaz

- Botón **Actualizar** junto a las acciones de la cabecera (Escanear QR, Limpiar, Logs).
- Texto de estado: versión instalada y, si corresponde, "Actualización disponible".
- Al pulsar: confirmación breve → "Actualizando…" → sondeo de `/api/status` hasta que
  el servicio vuelve con la nueva versión → recarga de la página.
- Errores mostrados en el mensaje de la UI y en `data/receptor-debug.log`.

### Instalador existente

- `instalar.sh` / `instalar.ps1` dejan de hacer `git pull`: quedan como instalación
  del servicio/autostart/dependencias. La actualización pasa a ser el botón web.
- El README se actualiza: "¿Cómo aplico una actualización?" → botón **Actualizar**
  en la web; el instalador ya no se usa para actualizar.

## Decisiones y supuestos

- Sin dependencias nuevas: `fetch` (Node 20+), `child_process`, `tar` del sistema.
- Se acepta la confianza ya existente en GitHub por HTTPS (misma que tenía `git pull`).
- La copia overlay no elimina archivos retirados del repo.
- El candado de actualización es en memoria (un solo proceso Node).
- El instalador deja de tocar git; una instalación que era clon puede quedar con
  el árbol de trabajo distinto a su HEAD (no afecta a la app).

## Verificación (para cuando se implemente)

- Simulación en este equipo con WSL (Ubuntu): levantar la app, servir un "remoto"
  local o usar GitHub, aplicar la actualización y comprobar: archivos nuevos, `data/`
  y `config.json` intactos, `npm install` solo si cambian dependencias, `data/update.json`,
  y la lógica de reinicio (con systemd real o un harness que sustituya el servicio).
- Windows: probar la extracción con `tar.exe` y la misma lógica.
- `node --check`, `npm test` existente, y prueba manual del botón.
