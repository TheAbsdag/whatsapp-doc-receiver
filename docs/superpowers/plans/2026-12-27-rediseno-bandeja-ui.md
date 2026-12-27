# Rediseño de bandeja UI — plan de implementación

> **For agentic workers:** Ejecutar con `executing-plans` en esta sesión. Marcar cada paso con `- [x]` al completarlo.

**Goal:** Implementar la dirección “bandeja operativa” aprobada en la UI real, con filtros de tipo/origen, fechas locales 12/24 h, búsqueda, vista previa lateral con paso adicional `Ver en grande` (visor ampliado dentro de la misma ventana, sin Fullscreen real), y retorno a la lista al terminar la impresión.

**Architecture:** Se mantiene el servidor HTTP plano y los tres archivos web, añadiendo un pequeño módulo ES `src/web/queue.js` para la cola FIFO (compartido con Node para pruebas unitarias). El servidor filtra y cuenta sobre el historial completo; el cliente solo dibuja la página actual. Vista previa, contexto, sistema, impresora y logs son paneles sobre la misma página.

**Tech Stack:** Node 20+, HTML/CSS/JS sin frameworks, API HTTP existente, pruebas `node:assert/strict`.

**Spec:** `docs/superpowers/specs/2026-12-27-rediseno-bandeja-ui-design.md`

## Global Constraints

- Sin dependencias nuevas de frontend; sin cambios de protocolo WhatsApp; sin push.
- Mantener `limit`, `offset`, `order=asc`, `tipo=todos|pdf|imagen|otros` y la respuesta pública actual.
- Filtros de tipo: `Todos`, `PDF`, `Imágenes`, `Otros`; origen: `Recibidos`, `Ambos`, `Enviados` (por defecto `Ambos`).
- Hora local del dispositivo, ciclo 12/24 h expuesto por el navegador, sin segundos; agrupar por día.
- Vista previa: panel lateral con vista previa + contexto; botón `Ver en grande` que abre el visor ampliado dentro de la misma ventana (sin API Fullscreen); el visor ampliado tiene el botón `Imprimir` y, al completar la solicitud de impresión de ese documento, todo vuelve a la lista.

## Review Focus

- Un documento sigue en cola mientras el usuario cambia filtros o página: debe imprimirse igual usando el objeto encolado, no un id buscado en la página actual.
- Un doble clic en `Imprimir` o en la acción de una fila no puede duplicar un trabajo en curso/en cola.
- Si la impresión desde la vista previa falla, la vista previa se cierra igual y el error queda visible en la pantalla principal.
- Un archivo no descargado desde la vista previa debe descargarse antes de previsualizar y no debe duplicar la descarga al imprimir.
- El filtro de origen y la búsqueda deben aplicarse antes de paginar y los conteos deben corresponder al otro filtro activo.

---

### Task 1: Filtrado y conteos en el servidor

**Files:**
- Modify: `src/index.js` (ruta `GET /api/documents`)
- Test: `test/simulate.js` (sección 18 o nueva sección)

**Interfaces:**
- Produce: `GET /api/documents?limit&offset&order&tipo&origen&q` → `{ documents, total, offset, limit, filters, counts: { tipo: {todos,pdf,imagen,otros}, origen: {recibido,ambos,enviado} } }`.
- `origen`: `ambos` (defecto), `recibido`, `enviado`. `q`: búsqueda sin distinguir mayúsculas en nombre, leyenda y remitente resuelto (`publico(d).from`).

- [x] Añadir helpers `coincideOrigen(d, origen)` y cálculo de facetas: counts de tipo con el origen y `q` activos; counts de origen con el tipo y `q` activos. Sanear parámetros inválidos a los valores por defecto.
- [x] Añadir pruebas en `test/simulate.js`: `origen=recibido` (5), `origen=enviado` (1, TESTDOC-5), `origen=ambos` (6), combinado `tipo=pdf&origen=enviado` (1), búsqueda por `foto` (TESTDOC-IMG) y por `juan` (TESTDOC-1 tras resolver contacto), y conteos recíprocos en la respuesta combinada.
- [x] Ejecutar `node test/simulate.js`; todas las comprobaciones deben pasar.

### Task 2: Estructura y estilos de la nueva bandeja

**Files:**
- Modify: `src/web/index.html`, `src/web/style.css`
- Referencia visual: `docs/ui-redesign/mockup-direction-1.html`

**Interfaces:**
- IDs de filtros: `#busqueda`, `#orden`, `[data-tipo]`, `[data-origen]`, `[data-count="tipo-*"]`, `[data-count="origen-*"]`, `#btn-limpiar-filtros`.
- Lista: `#lista`, `#vacio`, `#vacio-limpiar`, `#resumen`, `#formato-reloj`, `#btn-prev`, `#pagina-info`, `#btn-next`, `#btn-cola`, `#cola-count`, `#cola-tray`, `#cola-tray-texto`, `#cola-vaciar`.
- Cabecera/paneles: `#estado`, `#btn-abrir-impresora`, `#impresora-actual`, `#btn-sistema`, `#sistema-panel`, `#impresora-panel`, `#preview-panel`, `#preview-ampliar`, `#preview-imprimir`, `#preview-cerrar`, `#contexto-panel`, `#contexto-scrim`, `#logs-panel`, `#qr-panel`, `#toast`, `#mensaje`.

- [x] Reescribir `index.html` con la cabecera limpia, intro, buscador/orden, grupos segmentados de tipo y origen, resumen, lista, estado vacío, paginador, bandeja de cola, panel de contexto lateral, visor de vista previa, modales de sistema/impresora/logs y panel QR.
- [x] Reescribir `style.css` con el lenguaje visual del mockup, filas responsivas (tarjetas en móvil), objetivos táctiles ≥48px en `pointer: coarse`, botón activo relleno con ✓, panel lateral de vista/contexto y visor ampliado `position: fixed; inset: 0` con fondo atenuado y panel centrado grande dentro de la misma ventana (sin Fullscreen real).
- [x] Mantener estilos de `#preview-contenido iframe`/`img` para que el documento llene el área disponible; `#preview-panel:fullscreen` y `[hidden]` deben funcionar.

### Task 3: Controlador, cola y vista previa

**Files:**
- Create: `src/web/queue.js`, `test/queue.js`
- Modify: `src/web/app.js`, `src/index.js` (`STATIC_FILES` añade `/queue.js`), `package.json` (`test` incluye `node test/queue.js`)

**Interfaces:**
- `crearColaImpresion({ procesar, alCambiar })` → `{ agregar(doc, alTerminar), estaEnCola(id), vaciarPendientes(), estado() }`. `procesar(doc)` es async; `alTerminar(ok, error)` se llama al resolver o rechazar la impresión de ESE documento, antes de pasar al siguiente; `estado()` = `{ actual, pendientes, total }`.
- `app.js` es `<script type="module">` e importa `crearColaImpresion` desde `./queue.js`.

- [x] Crear `test/queue.js`: comprobar FIFO, deduplicación mientras está actual o pendiente, vaciado solo de pendientes, que el callback de la vista previa no se llama hasta resolver `procesar`, y que un fallo llama `alTerminar(false, error)` y no bloquea el siguiente.
- [x] Implementar `src/web/queue.js` y hacer pasar `node test/queue.js`.
- [x] Reescribir `app.js`: estado de filtros (`tipo`, `origen: 'ambos'`, `q`, `orden`), consulta a `/api/documents` con todos los parámetros, render por días, conteos, paginación, búsqueda con debounce, refresco automático que no interrumpe modales ni el foco dentro de la lista.
- [x] Implementar el panel lateral de vista previa/contexto (`abrirContexto(doc)`): descarga si falta, muestra la vista previa y el contexto; su botón `#preview-ampliar` (`Ver en grande`) abre el visor ampliado `#preview-panel` dentro de la misma ventana, con el archivo en `#preview-contenido` y el botón `#preview-imprimir` visible. No usar `requestFullscreen`.
- [x] Implementar impresión desde el visor ampliado: `#preview-imprimir` encola el documento con callback; deshabilita el botón y muestra `En cola…`/`Imprimiendo…`; al terminar la solicitud, cierra el visor ampliado, el panel lateral y vuelve a la lista mostrando éxito o error. Si el usuario cerró el visor mientras tanto, el callback no cierra otro documento abierto.
- [x] Mantener las acciones existentes: impresora y su guardado, QR, notificaciones, actualización, logs, limpieza con confirmación, contexto por fila, descarga y notificaciones de novedades.
- [x] Añadir `queue.js` a la whitelist estática y `node test/queue.js` a `npm test`.
- [x] Ejecutar `npm test`; todo debe pasar.

### Task 4: Ejecutar en local, validar comportamiento y medir recursos

**Files:**
- Modify (si hace falta): `README.md` (sección de uso diario/API con nuevos filtros y vista previa)

- [x] Ejecutar `npm start` en segundo plano en `127.0.0.1:8787` y comprobar `/api/status` y `/api/documents`.
- [x] Validar con una instancia aislada de prueba (API simulada + impresora simulada, sin tocar los datos reales) en el navegador: botones tipo/origen, combinación, búsqueda, agrupación de fechas 12 h, abrir vista previa lateral, pulsar `Ver en grande`, comprobar el visor ampliado dentro de la ventana, pulsar `Imprimir`, comprobar que el visor permanece hasta que la impresora simulada responde y luego vuelve a la lista.
- [x] Medir en la instancia real: tamaño de los recursos web, tiempo de respuesta de `/api/documents` (página normal y búsqueda) y memoria de trabajo/CPU del proceso Node tras carga inicial y unos segundos ociosos. Registrar cifras reales.
- [x] Revisar `git diff` y `git status`; confirmar que no se hizo commit ni push.
