# Actualización desde la web — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** botón **Actualizar** en la web que instala/actualiza la app bajando el `.tar.gz` oficial de GitHub (`main`), sin git, conservando `data/` y `config.json`, y reinicia el servicio sola.

**Architecture:** módulo nuevo `src/update.js` (resolución de versión, descarga+extracción+copia, detección de supervisor); dos endpoints en `src/index.js` (`GET /api/update/status`, `POST /api/update`) con candado en memoria; UI en `src/web` (botón + estado + sondeo tras reiniciar). Instaladores dejan de hacer `git pull`.

**Tech Stack:** Node 20+ stdlib (`fetch`, `child_process.spawnSync/spawn`, `fs`), `tar` del sistema (GNU/Linux, Windows 10+), `npm` existente.

**Spec:** `docs/superpowers/specs/2026-12-23-actualizacion-desde-web-design.md`

## Global Constraints

- Sin dependencias npm nuevas.
- Nunca copiar ni borrar `data/`, `config.json`, `.git/`, `node_modules/` durante el overlay.
- API solo loopback (ya lo es).
- Mensajes de error legibles en español.
- Sin `shell: true` al invocar `tar` ni `npm`.

## Review Focus

- GitHub caído / sin red: `/api/update/status` responde igual (`latest: null`, `error`) y `/api/status` sigue funcionando.
- Tarball inválido, `tar` ausente o carpeta extraída inesperada: error claro, sin dejar el overlay a medias, `data/.update` se limpia.
- `data/`, `config.json`, `.git` y `node_modules` intactos tras aplicar.
- `npm install` falla cuando cambian dependencias: error visible y **no** reinicia.
- Dos POST simultáneos: el segundo recibe `409`.
- Proceso no administrado por el servicio (p. ej. `npm start`): no termina; responde `restarting: false`.

---

### Task 1: `src/update.js` — versión instalada, último commit y estado

**Files:**
- Create: `src/update.js`
- Create: `test/update.js`

**Interfaces:**
- `infoInstalada(appDir) -> { version: string, commit: string|null }` — `version` de `package.json`; `commit` de `data/update.json` o, si no hay, de `.git/refs/heads/main`.
- `ultimoCommit({ repo, fetchImpl }) -> { commit, date, message }` — GitHub `repos/:repo/commits/main`; lanza `Error` legible si no-2xx o JSON inválido.
- `estado({ appDir, repo, fetchImpl }) -> { version, installedCommit, latest: {commit,date,message}|null, available: boolean, error?: string }` — nunca lanza.
- `REPO = 'TheAbsdag/whatsapp-doc-receiver'`.

- [ ] Test en `test/update.js`: `infoInstalada` con `data/update.json` presente; sin él y con `.git/refs/heads/main`; sin ninguno → `commit:null`. `estado` con `fetchImpl` falso (commit igual → `available:false`; distinto → `true`; red caída → `latest:null` y `error` string).
- [ ] Implementar y correr `node test/update.js` → OK.

### Task 2: `src/update.js` — descarga, extracción y overlay

**Files:** Modify `src/update.js`, `test/update.js`

**Interfaces:**
- `aplicar({ appDir, dataDir, repo, fetchImpl, run, log }) -> Promise<{ commit, deps: boolean }>`
  - `run(bin, args, opts) -> Promise<{ code, stderr }>` inyectable (por defecto `spawn` real).
  - Descarga `https://codeload.github.com/${repo}/tar.gz/${commit}`.
  - Sufijo esperado de la carpeta raíz extraída: `-main` o `-<sha>`; si no hay exactamente una carpeta → error.
  - Overlay desde la raíz extraída a `appDir` saltando `data`, `config.json`, `.git`, `node_modules`, `docs`.
  - Guarda antes `package.json` y `package-lock.json`; tras copiar, si cambiaron → `run('npm', ['install','--no-audit','--no-fund'], { cwd: appDir })`; si devuelve código ≠ 0 → lanza Error.
  - Escribe `data/update.json` = `{ commit, date }` (writeJsonAtomic).
  - `finally`: borra `dataDir/.update`.
- [ ] Tests con un `.tar.gz` real chico creado con `tar` en `test/.tmp/` y `fetchImpl` falso que devuelve `new Response(buffer)`: archivos nuevos copiados; `data/`, `config.json`, `.git` intactos; `data/update.json` escrito; con mismo `package.json` no corre npm (`deps:false`); con `package.json` distinto corre npm (`deps:true`); npm falla → lanza y no escribe `update.json`; HTTP 500 → lanza sin modificar archivos.
- [ ] Implementar y correr `node test/update.js` → OK.

### Task 3: `src/update.js` — detección de servicio y salida para reiniciar

**Files:** Modify `src/update.js`, `test/update.js`

**Interfaces:**
- `bajoServicio({ platform, env, taskExiste }) -> boolean` — linux: `!!env.INVOCATION_ID`; win32: `taskExiste()` (por defecto `spawnSync('schtasks', ['/Query','/TN','whatsapp-doc-receiver'])` código 0); otro: `false`.
- `salirParaReiniciar({ delayMs = 800, exit = (c)=>process.exit(c) }) -> void` — `setTimeout(() => exit(1), delayMs)`. El supervisor reinicia: systemd `Restart=on-failure` (5 s), Tarea programada `RestartCount 999` (1 min).

- [ ] Tests: linux con/sin `INVOCATION_ID`; win32 con `taskExiste` true/false; `salirParaReiniciar` llama `exit(1)` (usar delay 0).
- [ ] Implementar.

### Task 4: Endpoints en `src/index.js`

**Files:** Modify `src/index.js`, `test/update.js`

**Interfaces:**
- `createApp({ config, api, updater })`; `updater` por defecto `{ estado, aplicar, bajoServicio, salirParaReiniciar }` del módulo real (import `* as updateMod from './update.js'`).
- `GET /api/update/status` → 200 JSON de `updater.estado()`.
- `POST /api/update` →
  - si ya hay una en curso → 409 `{ error: 'Ya hay una actualización en curso' }`.
  - `aplicar()` → 200 `{ ok:true, commit, restarting }`; si `bajoServicio()` → `setTimeout(800ms)` llama `salirParaReiniciar()` (exit 1) después de responder; si no → `restarting:false`.
  - error → 500 `{ error }`.
- [ ] Tests en `test/update.js`: `createApp` con `updater` falso; status 200; POST 200 y `aplicar` llamado; segundo POST concurrente (promesa pendiente) → 409; `aplicar` lanza → 500 con mensaje. `restarting` según `bajoServicio`.
- [ ] Implementar y correr `npm test` + `node test/update.js` → OK.

### Task 5: UI — botón Actualizar, estado y recarga tras reinicio

**Files:** Modify `src/web/index.html`, `src/web/app.js`

- [ ] `index.html`: en `.cabe-info`, después de `#version-app`: `<span id="update-estado" class="version"></span>` y `<button id="btn-update" type="button" hidden>Actualizar</button>`.
- [ ] `app.js`:
  - `consultarUpdate()`: `GET /api/update/status`; muestra `update-estado` = `"Actualización disponible: <sha corto>"` si `available`, o `"Al día (v1.2.0)"` si no hay error; si hay `latest` y `available` → muestra `#btn-update`; si `error` → texto vacío (silencioso).
  - Llamar `consultarUpdate()` al inicio y cada 5 min.
  - Click en `#btn-update`: `confirm('¿Instalar la última versión? El servicio se reiniciará.')`; `POST /api/update`; deshabilitar botón; texto "Actualizando…"; si `restarting`: sondear `GET /api/status` cada 2 s hasta que `version !== versionActual` o timeout 90 s → `location.reload()`; si no `restarting` → mensaje "Actualizado. Reiniciá el servicio manualmente."; error → `setMensaje(error, true)` y rehabilitar.
  - `versionActual` guardada de `/api/status` (st.version).
- [ ] Verificar `node --check src/web/app.js` y que `GET /` incluye `btn-update` y `update-estado` (agregar assert en `test/simulate.js`).

### Task 6: Instaladores dejan de actualizar por git; README; versión 1.2.0

**Files:** Modify `instalar.sh`, `instalar.ps1`, `README.md`, `package.json`, `package-lock.json`

- [ ] `instalar.sh`: quitar el bloque `3-bis` de `git pull` (y la variable/candado asociado se mantiene). La sección de dependencias se queda.
- [ ] `instalar.ps1`: quitar el bloque `2-bis` de `git pull` y su comentario de cabecera.
- [ ] `package.json` y `package-lock.json` (raíz): `version` → `1.2.0`.
- [ ] `README.md`: tabla de API con `GET /api/update/status` y `POST /api/update`; "¿Cómo aplico una actualización?" → botón **Actualizar** en la web (descarga de GitHub, sin git, reinicia sola); instalador = solo instalación; quitar menciones de que el instalador actualiza con `git pull` y la fila del `index.lock` si ya no aplica (dejarla como histórico no; reemplazar por fallo de actualización web).
- [ ] Verificar `bash -n instalar.sh`, y `npm test` + `node test/update.js`.

### Task 7: Simulación WSL + cierre

- [ ] En WSL Ubuntu: `npm install`, `npm test`, `node test/update.js`.
- [ ] Simulación de reinicio/supervisor y del flujo HTTP en WSL (sin tocar la sesión real de WhatsApp): crear app falsa en `/tmp`, servir `GET/POST`, verificar overlay/`data`/`config.json`.
- [ ] Commit final y push.
