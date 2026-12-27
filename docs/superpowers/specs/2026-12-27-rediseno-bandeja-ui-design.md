# Rediseño de la bandeja de documentos — diseño aprobado

**Fecha:** 2026-12-27
**Referencia visual aprobada:** `docs/ui-redesign/mockup-direction-1.html`

## Intención

Convertir la tabla histórica en una bandeja operativa, táctil y clara para encontrar, revisar e imprimir documentos de WhatsApp, manteniendo la pila vanilla, el bajo consumo y el funcionamiento local.

## Decisiones aprobadas

- **Tipo de archivo como botones:** `Todos`, `PDF`, `Imágenes`, `Otros`. El activo se rellena, muestra ✓ y usa `aria-pressed="true"`; cada uno muestra su conteo. El filtro se guarda por navegador como hasta ahora.
- **Origen como botones:** `Recibidos`, `Ambos`, `Enviados`, con `Ambos` al centro y por defecto. Cada fila distingue el origen con icono, color y texto.
- **Búsqueda y orden:** búsqueda por nombre de archivo, remitente o leyenda; selector de orden con el estado actual visible (`Más recientes primero` / `Más antiguos primero`). Filtrado y conteos se resuelven en el servidor para no limitarse a la página visible.
- **Fechas claras:** agrupar por día local (`Hoy · …`, `Ayer · …`, fecha completa); mostrar solo la hora en cada fila. Usar la zona horaria del dispositivo y su ciclo de reloj de 12 o 24 horas según lo que exponga el navegador; sin segundos.
- **Filas operativas:** nombre del archivo, tipo y tamaño, origen y remitente, hora, disponibilidad del archivo (`En este equipo` / `Solo en WhatsApp`) y acciones. `Imprimir` es la acción primaria; `Vista previa` y `Contexto` son secundarias.
- **Vista previa en dos pasos:** al seleccionar un documento (`Vista previa` o el nombre del archivo) se abre el panel lateral del mockup con la vista previa y el contexto del chat. Desde ese panel, el botón `Ver en grande` abre el visor ampliado dentro de la misma ventana (el antiguo modal grande: fondo atenuado, panel centrado y documento protagonista), **sin usar la API Fullscreen ni ocupar el monitor completo**. Ese visor ampliado mantiene el botón `Imprimir`. Al pulsar `Imprimir` allí, el documento se encola y tanto el visor ampliado como el panel lateral vuelven a la lista principal cuando termina la solicitud de impresión de ese documento (éxito o error).
- **Cola de impresión:** FIFO, sin duplicados, un documento por vez; guarda el objeto del documento para no perder trabajos al cambiar filtros o páginas. La cola pendiente puede vaciarse sin cancelar el trabajo en curso.
- **Contexto:** panel lateral superpuesto (no comprime la lista) con los mismos 4 mensajes antes y hasta 4 después.
- **Sistema:** las funciones existentes siguen disponibles: escanear QR, activar notificaciones, actualizar app, logs, limpiar descargados y elegir/guardar impresora.
- **Paginación:** 25 elementos por página; el resumen muestra el rango visible y el total.
- **Sin dependencias nuevas** de frontend; sin cambios de protocolo WhatsApp.

## Criterios de aceptación

1. Los botones de tipo y origen filtran de verdad el historial completo y refrescan conteos, paginación y estado activo.
2. La búsqueda y el orden funcionan junto con ambos filtros; la API conserva compatibilidad con `limit`, `offset`, `order` y `tipo`.
3. Las fechas se agrupan por día local y respetan el formato de 12/24 horas del dispositivo; en este equipo se ve 12 h con `a. m.`/`p. m.`.
4. Desde una fila se abre el panel lateral de vista previa/contexto; su botón `Ver en grande` abre el visor ampliado dentro de la misma ventana con el documento como protagonista y el botón `Imprimir`; al imprimir desde el visor ampliado, permanece hasta que termina la solicitud de impresión y luego cierra todo y vuelve a la lista.
5. Las funciones de sistema (QR, notificaciones, actualización, logs, limpieza, impresora) siguen operativas.
6. `npm test` pasa y la UI se valida en ejecución local; no se hace push.
