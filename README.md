# whatsapp-doc-receiver

Receptor **headless** de documentos de WhatsApp para una máquina **Fedora Linux liviana**. Un solo proceso Node: Baileys (protocolo WhatsApp Web) + una mini web GUI servida en `http://127.0.0.1:8787`. **Sin Electron, sin navegador, sin bases de datos.**

> ⚠️ Baileys usa el **protocolo no oficial** de WhatsApp Web. Recomendación fuerte: vincula un **número dedicado** (SIM secundaria o línea de solo WhatsApp), nunca tu número personal. Existe riesgo de bloqueo de la cuenta (ver [Riesgos](#riesgos-y-privacidad)).

## Qué hace

1. Se conecta a WhatsApp por QR (la primera vez, o si se desvincula) y queda enlazado en segundo plano.
2. Cuando llega un **documento o imagen**, lo registra en `data/documents.json` (escritura atómica) y avisa con una **notificación no intrusiva** (aviso del navegador + toast, **sin enviar ningún mensaje**).
3. La web (`http://127.0.0.1:8787`) muestra una bandeja paginada (**25 elementos por página**) con búsqueda, filtros en botones por **tipo** (`Todos`, `PDF`, `Imágenes`, `Otros`) y **origen** (`Recibidos`, `Ambos`, `Enviados`), orden explícito y documentos agrupados por día local. La hora sigue el formato de reloj de 12 o 24 horas que expone el dispositivo. Solo se listan documentos/imágenes con media descargable: los stubs de view-once ya vistos (sin URL/clave) y el historial vencido sin metadatos no aparecen como documentos rotos.
4. **Vista previa** abre un panel lateral con el PDF/imagen y el contexto del chat; hacer clic sobre la propia vista previa (o pulsar **Ver en grande**) abre el visor ampliado dentro de la misma ventana (sin pantalla completa real) con el botón **Imprimir**. Al terminar la solicitud de impresión de ese documento, el visor se cierra y vuelve a la lista. **Descargar** guarda el archivo en `~/WhatsAppDocs/` y **Imprimir** descarga si hace falta y manda a la impresora **de a un documento por vez**.
5. El **contexto del documento** es de solo lectura: **hasta 4 mensajes anteriores y hasta 4 posteriores** al archivo (según lo que haya llegado). Refresco automático cada 5 segundos (se pausa mientras hay un panel abierto o el foco está en la lista).

## Requisitos

| Qué | Detalle |
|---|---|
| OS | Fedora Linux (cualquiera con CUPS) |
| Node.js | **20.0 o superior** (`sudo dnf install nodejs npm`) |
| CUPS | `sudo dnf install cups-client`; impresora configurada: `lpstat -p` |
| Teléfono | Un WhatsApp con un número dedicado (recomendado) |
| Windows (opcional, multiplataforma) | Windows 10/11 con Node 20+; para imprimir: [SumatraPDF](https://www.sumatrapdfreader.org/) portable en el PATH (o `"pdfBin"` en `config.json`) |

## Instalación de un clic (web automática — recomendado)

Pensado para una máquina **sin teclado**: tras el login la web se abre sola **una vez en el navegador predeterminado** (sin pantalla completa); si se cierra, se reabre con el acceso directo del escritorio.

**Preparación (una sola vez, la hace quien copia los archivos, con teclado):**

```bash
# 1) Copiar la carpeta a ~/whatsapp-doc-receiver (o la ruta que quieras, sin espacios)
# 2) Datos previos (a menos que el instalador pueda usar sudo sin contraseña):
sudo dnf install nodejs npm cups-client
# 3) Marcar como ejecutables (si la copia desde Windows/USB perdió los permisos):
cd ~/whatsapp-doc-receiver && chmod +x instalar.sh kiosk.sh Instalar.desktop
```

**En la máquina del usuario final (solo mouse):** doble clic en `Instalar.desktop` → si GNOME pregunta, **"Confiar y lanzar"** (una vez, con el mouse). El instalador:

1. Verifica (e instala si hay sudo sin contraseña) `node >= 20` y `cups-client`; si falta algo, muestra el error en una ventana (zenity) — nada de terminal.
2. `npm install` (baileys + pino + qrcode).
3. Genera la unidad del servicio **con la ruta real de node y del proyecto** (`sed` sobre `whatsapp-doc-receiver.service`) y la deja en `~/.config/systemd/user/`, con `systemctl --user enable --now`.
4. Configura la **apertura automática**: en el próximo inicio de sesión la web se abre sola UNA vez en el navegador predeterminado (`xdg-open`, sin pantalla completa), y crea un acceso directo **"Receptor de documentos"** en el escritorio para reabrirla a mano.
5. Espera a que la web responda y la abre para **escanear el QR** con WhatsApp.

El detalle de todo queda en `instalacion.log` (dentro de la carpeta del proyecto). **Re-ejecutable**: si ya está instalado, reinstala dependencias/servicio, reinicia el servicio y reabre la web. El instalador **ya no actualiza el código por git**: para actualizar está el botón **Actualizar app** en la propia web (ver [Actualizar la app](#actualizar-la-app)).

**Pantalla táctil:** la web está optimizada con `@media (pointer: coarse)` — botones de al menos 48 px, texto y filas mayores en dispositivos táctiles, y el refresco automático se pausa mientras se toca una acción (el toque nunca se pierde).

**Reabrir a mano:** doble clic en el acceso directo **"Receptor de documentos"** del escritorio (Linux) o **Receptor de documentos.lnk** (Windows). Funciona aunque la sesión guardada siga activa; si la sesión fue desvinculada, la web muestra el QR para vincular de nuevo.

## Instalación manual (alternativa)

```bash
# 1) Copiar el proyecto (por ejemplo en ~/)
cd ~
git clone https://github.com/TheAbsdag/whatsapp-doc-receiver.git whatsapp-doc-receiver   # o copiar la carpeta
cd whatsapp-doc-receiver

# 2) Dependencias (solo baileys, pino, qrcode)
npm install

# 3) Prueba manual (ver más abajo)
npm start
```

La primera vez: abre `http://127.0.0.1:8787`, el estado mostrará **"Desconectado (requiere QR)"**, y en tu teléfono:

> **WhatsApp → Ajustes → Dispositivos vinculados → Vincular dispositivo** → escanea el QR de la página (botón **Escanear QR**).

Tras el enlace, la sesión queda en `data/auth/` y **no** se pedirá QR de nuevo.

## Servicio systemd (usuario)

```bash
mkdir -p ~/.config/systemd/user
cp whatsapp-doc-receiver.service ~/.config/systemd/user/

# IMPORTANTE: si node no está en /usr/bin/node (p. ej. nvm/fnm),
# ajusta ExecStart con la ruta de:  command -v node
# y WorkingDirectory con la carpeta real del proyecto (%h = tu home).

systemctl --user daemon-reload
systemctl --user enable --now whatsapp-doc-receiver
systemctl --user status whatsapp-doc-receiver
```

- Arranca en cada login (`WantedBy=default.target`), tipo `simple`, `Restart=on-failure`, `RestartSec=5`, `After=network-online.target`.
- Logs: `journalctl --user -u whatsapp-doc-receiver -f`
- Reiniciar: `systemctl --user restart whatsapp-doc-receiver`
- (Opcional, arranque sin login) `loginctl enable-linger $USER`

## Windows (multiplataforma)

El mismo proyecto corre en Windows 10/11: el núcleo (Baileys + HTTP + web) es 100 % multiplataforma y está probado; lo único distinto son la impresión y el "servicio".

**Instalación de un clic** (equivalente de `Instalar.desktop`):

```powershell
powershell -ExecutionPolicy Bypass -File .\instalar.ps1
```

`instalar.ps1` verifica Node 20+, hace `npm install`, crea y **reinicia** la tarea programada **`whatsapp-doc-receiver`** (OnLogon, reinicio ante fallos cada 1 min — equivalente a `Restart=on-failure`), registra **`whatsapp-doc-web`** (abre el **navegador predeterminado** con la web UNA vez al iniciar sesión, sin pantalla completa; **desregistra el antiguo kiosko** de Edge si existía) y crea el acceso directo **Receptor de documentos.lnk** en el escritorio. Al final abre la web para el QR. Detalle en `instalacion-windows.log`. Para desinstalar: `Unregister-ScheduledTask whatsapp-doc-receiver` (y `whatsapp-doc-web`). No actualiza el código por git: las actualizaciones se hacen desde la web con **Actualizar app**.

**Diferencias con Linux:**

| | Linux (Fedora) | Windows |
|---|---|---|
| Impresora | CUPS (`lp`, `lpstat -a`) | **SumatraPDF** (`-print-to`) — portable, sin instalación; detección vía `Get-Printer` (con fallback por registro si WMI está restringido) |
| Servicio | systemd de usuario | Tareas programadas (OnLogon + restart on failure) |
| Web automática | Autostart + `xdg-open` (una vez, sin pantalla completa) | Tarea `whatsapp-doc-web` + acceso directo en el escritorio |
| Carpeta de descargas | `~/WhatsAppDocs` | `%USERPROFILE%\WhatsAppDocs` (mismo `config.json`) |

Si SumatraPDF no está, la app sigue funcionando (descarga y web OK) y la impresión devuelve un error explicativo en la UI con la solución.

## Publicar releases con GitHub Actions (Linux + Windows)

El repo trae `.github/workflows/release.yml`: al empujar un tag `v*`, cada release genera **dos artefactos** (un `.tgz` por SO) que ejecutan antes `npm test` en runners reales de Ubuntu y Windows.

```bash
# una vez:  gh auth login
# crear el repo y subir:
git init -b main
git add -A && git commit -m "whatsapp-doc-receiver"
gh repo create whatsapp-doc-receiver --public --source=. --push

# cada publicación:
git tag v1.0.0 && git push origin v1.0.0
# → Actions crea la release "v1.0.0" con:
#   whatsapp-doc-receiver-1.0.0-ubuntu-latest.tgz
#   whatsapp-doc-receiver-1.0.0-windows-latest.tgz
```

Los `.tgz` respetan `.gitignore` (`npm pack`): no llevan `node_modules` ni `data`. En Windows se abren con `tar.exe` (incluido en Windows 10+) o 7-Zip; en Linux, `tar xzf`. El flujo completo (tests en ambos SO + empaquetado + release) quedó validado end-to-end: la release `v1.0.0` se generó en GitHub Actions con los artefactos de Ubuntu y Windows.

## Uso diario

Servicio arriba → documento recibido → filtrar o buscar → **Vista previa** (opcional) → **Ver en grande** (visor ampliado dentro de la ventana) → **Imprimir**. **Imprimir** descarga automáticamente si hace falta y manda a la cola de impresión **de a un documento por vez**: si se pulsa Imprimir en varios seguidos, todos se imprimen en orden (nada se salta). La cola muestra el trabajo actual y los pendientes; **Vaciar pendientes** quita los que aún no empezaron sin cancelar el que está en curso.

- **Filtros y búsqueda**: los botones de **Tipo de archivo** y **Origen** muestran cuál está activo (relleno + ✓ + `aria-pressed`) y su conteo; los conteos se recalculan con el otro filtro y la búsqueda. La búsqueda cubre nombre de archivo, leyenda y remitente resuelto. **Limpiar filtros** vuelve a `Todos` + `Ambos`. El tipo se recuerda por navegador.
- **Fechas**: los documentos se agrupan bajo `Hoy`, `Ayer` o la fecha completa local; cada fila muestra solo la hora. Se usa la zona horaria del dispositivo y el ciclo de reloj de 12 o 24 h que expone el navegador (en este equipo, 12 h con `a. m.`/`p. m.`).
- **Notificaciones no intrusivas**: al llegar un documento (o al perderse/restablecerse la conexión) hay un toast en la esquina y, con el permiso activado (botón **"Activar notificaciones"**), un aviso del navegador. **El programa nunca envía mensajes de WhatsApp.**
- **Contexto del documento**: al seleccionar un documento se abre el panel lateral con su vista previa y la **ventana alrededor del archivo**: hasta **4 mensajes anteriores** y hasta **4 posteriores** (los que hayan llegado; si no hay, muestra los que existan). La ventana se **guarda por documento** en `data/documents.json` al registrarse (los mensajes posteriores se suman a medida que llegan); para documentos recibidos antes de esta versión se reconstruye con mejor esfuerzo desde `data/chatlog.json`.
- **Sistema (botón de engranaje)**: reúne **Escanear QR**, **Activar notificaciones**, **Actualizar app**, **Ver logs** y **Limpiar archivos**. La limpieza elimina TODOS los archivos descargados de la máquina (con confirmación; el historial se conserva y los documentos vuelven a **"Solo en WhatsApp"**). Además el servicio borra automáticamente y en silencio los archivos descargados de más de **3 días** (al arrancar y cada 10 min). Esto no afecta el historial en `data/documents.json`.
- **Historial**: todos los documentos registrados se guardan y **se recuperan tras reiniciar el equipo** (se cargan de `data/documents.json` al arrancar). Al reconectar, también se registran **los documentos recibidos mientras el equipo estuvo apagado o sin red** (catch-up). Al **vincular por primera vez**, además se aprovecha la **sincronización de historial** que WhatsApp envía desde el teléfono (si la envía: cubre chats recientes, sin garantías ni historial completo). No se pide el historial completo a propósito (evita consumir RAM en máquinas con poca memoria). Ver Solución de problemas.
- **Impresora**: el chip de impresora de la cabecera abre el selector con las impresoras detectadas por el sistema (`lpstat -a`); la primera opción, "(Por defecto — impresora del sistema)", equivale a `lp` sin `-d`; cualquier otra equivale a `lp -d <nombre>`. Si la detección falla (sin CUPS) se muestra el aviso y se puede guardar igualmente el nombre manualmente si se conoce.
- Los archivos quedan en `~/WhatsAppDocs/` (configurable en `config.json`).
- El estado muestra **Conectado / Reconectando / Desconectado (requiere QR)** y el QR se refresca automáticamente cuando hace falta.

## Actualizar la app

En el panel **Sistema** (engranaje) aparece **Actualizar app** cuando hay un commit nuevo en `main` respecto al instalado (también se enciende un punto ámbar en el engranaje). La web consulta GitHub cada tanto; si está todo igual muestra "Al día".

1. Abrir **Sistema** → clic en **Actualizar app** → confirmar.
2. El servidor (mismo proceso Node) baja el `.tar.gz` oficial del último commit de `main` desde GitHub, lo extrae con el `tar` del sistema y copia los archivos sobre la carpeta de la app.
3. Conserva `data/` (sesión, documentos, logs), `config.json` (impresora), `.git/`, `node_modules/` y `docs/`. Si `package.json` o `package-lock.json` cambiaron, ejecuta `npm install`.
4. Sale con código 1 para que lo reinicie el supervisor: systemd de usuario en Linux (~5 s) o la Tarea programada en Windows (~1 min). La página espera y se recarga sola.

No usa git ni el instalador: sirve igual en un clon que en una carpeta copiada a mano, en Fedora o Windows. Si la app se inició a mano (`npm start`), no hay supervisor: se aplican los archivos y la web avisa que hay que reiniciar el proceso. El detalle queda en el log (**Sistema → Ver logs**).

## API (solo loopback)

| Endpoint | Resultado |
|---|---|
| `GET /api/status` | `{ connected, loggedIn, requiresQr, lastMessageAt }` |
| `GET /api/update/status` | `{ version, installedCommit, latest: { commit, date, message } \| null, available, error? }` — consulta GitHub (último commit de `main`) |
| `POST /api/update` | descarga el `.tar.gz` oficial de `main`, lo aplica conservando `data/` y `config.json`, corre `npm install` si cambiaron dependencias y reinicia el servicio → `{ ok, commit, deps, restarting }` \| `409` si ya hay una en curso |
| `GET /api/qr` | `{ qrBase64 }` (PNG) o `404` si no hay QR pendiente |
| `GET /api/documents` | lista **paginada** y filtrada: `{ documents, total, offset, limit, filters, counts }` — `?limit=25&offset=0`, `&order=asc`, `&tipo=todos\|pdf\|imagen\|otros`, `&origen=ambos\|recibido\|enviado`, `&q=texto`; `counts` trae los conteos de los botones de tipo y origen |
| `POST /api/documents/:id/download` | descarga la media a `~/WhatsAppDocs/` → `{ ok, fileName, path }` |
| `GET /api/documents/:id/file` | sirve el archivo descargado (vista previa; solo desde `downloadsDir`) |
| `POST /api/documents/:id/print` | ejecuta `lp` → `{ ok, message }` |
| `GET /api/documents/:id/contexto` | ventana del documento: `{ before, after, filename, ... }` — hasta 4 mensajes antes y hasta 4 después |
| `GET /api/chat/:jid/messages` | `{ chat, messages }` — últimos mensajes del chat (`?limit=10`, útil para depuración) |
| `GET /api/debug-log` | `{ file, lines }` — últimas líneas del log de diagnóstico (`data/receptor-debug.log`) |
| `POST /api/limpiar` | elimina TODOS los archivos descargados (los registros pasan a `status: pending`; en la UI se muestran como "Solo en WhatsApp") → `{ ok, borrados, bytes }` |
| `GET/POST /api/printer` | leer/guardar el nombre de impresora |
| `GET /api/printers` | `{ printers: [...], error? }` — impresoras del sistema (`lpstat -a`) |

Errores en JSON `{ "error": "..." }`: `404` documento inexistente, `409` imprimir sin descargar, `500` fallo de descarga/impresión.

## Configuración (`config.json`)

```json
{
  "port": 8787,
  "host": "127.0.0.1",
  "downloadsDir": "~/WhatsAppDocs",
  "printer": ""
}
```

`host` es fijo a loopback por diseño; no lo cambies a `0.0.0.0`. Opcionales (solo tests): `lpBin` y `lpArgsPrefix`.

## Estructura

```
package.json
config.json              # puerto, carpeta de descargas, impresora
whatsapp-doc-receiver.service
Instalar.desktop         # doble clic = instalación (web automática Linux)
whatsapp-doc-kiosk.desktop  # autostart: abre la web una vez al login (plantilla)
instalar.sh              # instalador de un clic (Linux)
instalar.ps1             # instalador de un clic (Windows; web en navegador predeterminado)
kiosk.sh                 # abre la web UNA vez en el navegador predeterminado
.gitattributes           # LF forzado para scripts/servicios (Linux)
.github/workflows/release.yml  # releases Linux + Windows (tag v*)
src/
  index.js               # servidor HTTP plano + API + arranque
  baileys.js             # conexión, QR, reconexión, descarga de media
  mensajes.js            # desempaqueta view-once/ephemeral y valida media descargable
  update.js              # actualización desde la web: baja GitHub, copia, reinicia
  store.js               # data/documents.json + chatlog.json (JSON atómico)
  diag.js                # registro de diagnóstico en data/receptor-debug.log
  printer.js             # lp/lpstat (CUPS) y SumatraPDF/Get-Printer (Windows)
  files.js               # saneado de nombres, colisiones, escritura atómica
  web/                   # index.html, app.js, queue.js, style.css
test/
  simulate.js            # simulación sin WhatsApp (npm test)
  queue.js               # cola FIFO de impresión del cliente (npm test)
  mensajes.js            # validación de view-once y media sin metadatos (npm test)
  update.js              # tests de la actualización (tarball real + fetch simulado)
  fake-lp.js             # lp falso para el test
data/                    # sesión auth + documentos.json (gitignored)
```

## Pruebas sin WhatsApp (`npm test`)

El entorno de desarrollo no tiene WhatsApp real, CUPS ni systemd, así que la simulación inyecta documentos de prueba en el store y verifica el flujo completo contra un servidor real en un puerto efímero:

- saneado de nombres (`../../etc/passwd`, rutas de Windows, controles) y colisiones `(1)`, `(2)`;
- la página carga y `GET /api/documents` devuelve los registros;
- **descarga** de media simulada → archivo guardado con nombre final correcto y registro `downloaded`;
- **impresión** con un `lp` simulado (verifica argumentos `-d impresora -- archivo`), y el fallo de CUPS se reporta en `message`;
- **paginación** (`limit`/`offset`/`total`, `order=asc`), **contexto de chat** (`/api/chat/:jid/messages`, recorte a 10), **vista previa** (`/api/documents/:id/file`: 200/409/403, contenido correcto) y **recuperación del historial tras un reinicio simulado** (store recargado de disco);
- **ventana por documento**: 4 mensajes antes + hasta 4 después (tope), mensajes entre archivos que cuentan para ambos, alias teléfono ↔ `@lid`, nombres legibles y reconstrucción desde el chatlog para documentos viejos;
- **filtros por origen y búsqueda**, con conteos recíprocos, y **persistencia por lotes** para que la sincronización de historial no reescriba disco por cada mensaje;
- **validación de mensajes**: desempaqueta `viewOnceMessageV2`, `documentWithCaptionMessage` y `ephemeralMessage`; descarta stubs sin `url`/`mediaKey` y verifica que el registro sea visible. Si una URL vieja responde 403/404/410, pide al teléfono un reenvío de media con espera acotada y reintenta una vez;
- errores: `404` id inexistente, `409` imprimir sin descargar; QR PNG base64; persistencia atómica sin `.tmp` residuales.

```bash
npm test    # → SIMULACIÓN OK + COLA DE IMPRESIÓN OK + MENSAJES OK + UPDATE OK
```

`npm test` corre también `test/queue.js` (FIFO, deduplicación, callbacks de la vista previa y errores), `test/mensajes.js` (contenedores view-once/ephemeral y stubs sin media) y `test/update.js` (actualización desde la web): usa un `.tar.gz` real creado con el `tar` del sistema y un `fetch` simulado, y verifica la copia de archivos, que `data/`, `config.json`, `.git`, `node_modules` y `docs` queden intactos, que `npm install` corra solo si cambian dependencias, los errores (HTTP 500, npm que falla) y los endpoints `/api/update/status` y `POST /api/update` (incluido el `409` de dos actualizaciones a la vez).

En la máquina Fedora, sustituye la impresora simulada por una real: `lpstat -p` y, si no hay ninguna, crea una de pruebas con `lpadmin` (`lpadmin -p test -E -P /usr/share/cups/model/...` o un filtro "Raw").

## Solución de problemas

Las soluciones con comandos de terminal (`systemctl`, `journalctl`, `chmod`, `lpstat`) requieren una persona con teclado o acceso SSH; el resto se hacen solo con el mouse.

| Problema | Solución |
|---|---|
| `Instalar.desktop` se abre como texto | Falta el bit ejecutable (pasa al copiar desde Windows/USB). Con mouse: botón derecho → Propiedades → Permisos → "Permitir ejecutar el archivo como programa", o una vez con teclado: `chmod +x Instalar.desktop instalar.sh kiosk.sh` |
| La web no se abre sola al iniciar | `systemctl --user enable --now whatsapp-doc-receiver` debe estar activo; revisa `~/.config/autostart/whatsapp-doc-kiosk.desktop` (debe apuntar a la ruta real de `kiosk.sh`) y que haya sesión gráfica (autologin activado) |
| Reabrir la web manualmente | Doble clic en el acceso directo **"Receptor de documentos"** del escritorio |
| Desactivar la apertura automática | `rm ~/.config/autostart/whatsapp-doc-kiosk.desktop` (la web se sigue pudiendo abrir con el acceso directo) |
| "Reconectando" sin QR | Espera: reconexión automática con backoff (2s→30s). Si persiste: `journalctl --user -u whatsapp-doc-receiver -f` |
| "Desconectado (requiere QR)" y el log repite `405 Connection Failure` | WhatsApp retiró la revisión de WhatsApp Web que la app anunciaba. La app resuelve la versión **en vivo** al conectar (en Logs: `BAILEYS versión WA Web en vivo: …`). Si persiste: actualizá (ver "¿Cómo aplico una actualización?") y reiniciá el servicio (`systemctl --user restart whatsapp-doc-receiver`). Reintentar sin actualizar no sirve: se repite el 405 cada 30 s con la misma versión vieja |
| Sesión desvinculada / otro teléfono | La app lo detecta (`DisconnectReason.loggedOut`), limpia `data/auth/` y muestra un QR fresco en la web. Si no aparece: `systemctl --user restart whatsapp-doc-receiver` |
| Documentos anteriores no aparecen tras reiniciar | Desde esta versión se recargan solos (se guardan en `data/documents.json` y el arranque los carga). Si no aparecen, verifica que el registro exista en ese archivo |
| Mensajes de antes de instalar el receptor | No se pueden recuperar: WhatsApp no entrega historial antiguo al protocolo. Al vincular, el receptor registra lo que el teléfono envíe en la sincronización inicial (chats recientes, no garantizado) y desde ahí en adelante |
| Ver qué falla (documentos anteriores, conexión, descargas) | **Sistema → Ver logs** en la web (últimas 120 líneas de `data/receptor-debug.log`; también `data/baileys.log` con el detalle JSON del protocolo) |
| ¿Cómo aplico una actualización? | **Sistema → Actualizar app** en la web (ver [Actualizar la app](#actualizar-la-app)): baja el código oficial de GitHub sin git y reinicia el servicio sola. El instalador (`Instalar.desktop` / `instalar.ps1`) ya no actualiza: solo instala/reinicia. Si la app corre a mano (`npm start`), reiniciá el proceso después |
| La web dice "No se pudo actualizar: …" | Mirá el texto (p. ej. "GitHub respondió 403/500", "sin red", "falló npm install"). Reintentar cuando vuelva la red. Si el mensaje dice que el servicio no volvió a tiempo, recargá la página o `systemctl --user restart whatsapp-doc-receiver` |
| "No se pudo leer el log: No encontrado" | El servicio está corriendo **código viejo** (la página y el botón vienen de disco, pero el proceso en memoria no tiene la ruta). Reiniciá el servicio: `Restart-ScheduledTask whatsapp-doc-receiver` (Windows) o `systemctl --user restart whatsapp-doc-receiver` (Linux), y recargá la página con F5. En **Sistema** debe aparecer la versión actual |
| Al vincular por primera vez la web tarda en responder | WhatsApp envía un lote grande de historial (puede incluir miles de mensajes). Es normal que la sincronización tarde; el receptor procesa el lote por tandas para que la web y el estado sigan respondiendo mientras termina |
| No llegan mensajes | La app ve mensajes nuevos tras el enlace (+ catch-up al reconectar). Verifica que el ítem sea un documento/imagen (no un sticker/enlace) y que el registro esté en `data/documents.json` |
| Descarga falla: media expirada | WhatsApp expira las URLs de media (403/404/410). El receptor pide un reenvío al teléfono y reintenta; si la media ya no se puede recuperar, la UI muestra **“El archivo expiró en WhatsApp o no se pudo recuperar (media vencida)”** |
| "Impresora no encontrada" | `lpstat -p` / `lpadmin -p NOMBRE -E`; prueba `lp -d NOMBRE ~/WhatsAppDocs/archivo.pdf`. Revisa que `cups-client` esté instalado: `dnf list installed cups-client` |
| `lp` imprime en otra impresora | Configura el nombre en el campo de la web (o `config.json → printer`) y guarda; deja vacío para la por defecto |
| No arranca el servicio | `systemctl --user status`, revisa `ExecStart` (ruta real de node: `command -v node`) y `WorkingDirectory` |
| Puerto 8787 ocupado | Cambia `port` en `config.json` |

## Riesgos y privacidad

- **Baneo**: el protocolo de WhatsApp Web es no oficial y usar Baileys viola los términos de WhatsApp; hay riesgo de bloqueo de la cuenta. Usa un **número dedicado**. La aplicación **no** intenta evadir detecciones ni trucos "anti-ban".
- **Seguridad local**: el servidor escucha solo en `127.0.0.1`; no lo expongas. Los nombres de archivo se sanean y `lp` se invoca con `spawn/binario + argumentos` (nunca una cadena shell), por lo que un nombre malicioso no puede inyectar comandos.
- La sesión y los registros contienen datos de tus contactos; `data/` está en `.gitignore`.
