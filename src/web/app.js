'use strict';

const $ = (sel) => document.querySelector(sel);

const PAGE = 25; // elementos por página (la vista principal se mantiene esquelética)

let avisoTimer = null;
let toastTimer = null;
let ordenAsc = false; // por defecto: más recientes primero
let pagina = 0;
let docsTotal = 0;
let documentosActuales = [];

// Cola de impresión: los clics NUNCA se descartan; se imprimen de a un
// documento (descarga automática si hace falta) para no "saltarse" ninguno.
let cola = [];
let procesandoId = null;

// Detección de novedades para la notificación no intrusiva.
let primeraCarga = true;
let ultimoIdNuevo = null;
let ultimoEstadoClave = null;

let refrescando = false;

// Versión que está corriendo (se usa para detectar que el servicio ya volvió
// después de una actualización).
let versionActual = '';

// Preferencia de vista: el filtro "Tipo" se guarda POR NAVEGADOR (localStorage)
// para que sobreviva a recargar o reabrir la web. Si el navegador bloquea el
// almacenamiento, la app funciona igual: solo no recuerda la selección.
const CLAVE_FILTRO = 'wdr.filtroTipo';

function leerFiltro() {
  try { return localStorage.getItem(CLAVE_FILTRO) || 'todos'; } catch { return 'todos'; }
}

function guardarFiltro(valor) {
  try { localStorage.setItem(CLAVE_FILTRO, valor); } catch { /* sin almacenamiento: solo esta sesión */ }
}

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `HTTP ${res.status}`);
  }
  return data;
}

function fmtBytes(n) {
  if (typeof n !== 'number' && !n) return '—';
  if (n < 1024) return `${n} B`;
  const unidades = ['KB', 'MB', 'GB'];
  let v = n;
  let i = -1;
  do {
    v /= 1024;
    i++;
  } while (v >= 1024 && i < unidades.length - 1);
  return `${v.toFixed(1)} ${unidades[i]}`;
}

function fmtFecha(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-ES', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

function fmtHora(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-ES', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

function setMensaje(texto, esError = false) {
  const el = $('#mensaje');
  el.textContent = texto;
  el.className = 'mensaje ' + (esError ? 'error' : 'ok');
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => {
    el.textContent = '';
    el.className = 'mensaje';
  }, 8000);
}

/** Aviso no intrusivo en la esquina (toast). */
function toast(texto) {
  const el = $('#toast');
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 6000);
}

/** Notificación del sistema + toast discreto. NUNCA envía mensajes de WhatsApp. */
function notificar(titulo, cuerpo) {
  toast(`${titulo}: ${cuerpo}`);
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(titulo, { body: cuerpo });
    } catch { /* el navegador puede bloquearla; el toast ya avisó */ }
  }
}

function renderEstado(st) {
  versionActual = st.version || versionActual;
  const el = $('#estado');
  if (st.requiresQr) {
    el.textContent = 'Desconectado (requiere QR)';
    el.className = 'estado bad';
  } else if (st.connected) {
    el.textContent = 'Conectado';
    el.className = 'estado ok';
  } else {
    el.textContent = 'Reconectando…';
    el.className = 'estado warn';
  }
  $('#ultimo-mensaje').textContent = st.lastMessageAt
    ? `Último mensaje: ${fmtFecha(st.lastMessageAt)}`
    : '';
  // Tolerante: #version-app existe en index.html actual; si falta (copia de
  // archivos incompleta) no debe romper la UI.
  const ver = $('#version-app');
  if (ver) ver.textContent = st.version ? `v${st.version}` : '';
  $('#qr-panel').hidden = !st.requiresQr;
  if (st.requiresQr) cargarQr();
}

async function cargarQr() {
  try {
    const { qrBase64 } = await api('/api/qr');
    $('#qr-img').src = 'data:image/png;base64,' + qrBase64;
    $('#qr-img').hidden = false;
    $('#qr-msg').textContent = '';
  } catch {
    $('#qr-img').hidden = true;
    $('#qr-msg').textContent = 'Aún no hay QR disponible; la conexión se está preparando (revisa los logs del servicio si persiste).';
  }
}

/** Carga el dropdown con las impresoras del sistema (lpstat -a). */
async function cargarImpresoras(seleccion) {
  const sel = $('#impresora');
  const actual = seleccion !== undefined ? seleccion : sel.value;
  let lista = [];
  let error = '';
  try {
    const r = await api('/api/printers');
    lista = r.printers || [];
    error = r.error || '';
  } catch (e) {
    error = e.message;
  }
  sel.textContent = '';
  sel.appendChild(new Option('(Por defecto — impresora del sistema)', ''));
  for (const nombre of lista) sel.appendChild(new Option(nombre, nombre));
  if (actual && ![...sel.options].some((o) => o.value === actual)) {
    sel.appendChild(new Option(`${actual} (no disponible)`, actual));
  }
  if (actual) sel.value = actual;
  $('#impresoras-aviso').textContent = error
    ? `No se pudo detectar impresoras: ${error}`
    : '';
}

function crearFila(doc) {
  const tr = document.createElement('tr');
  tr.dataset.id = doc.id;
  tr.dataset.jid = doc.remoteJid || '';
  tr.title = 'Toca la fila para ver el contexto del chat';

  // Fecha y hora
  const tdFecha = document.createElement('td');
  tdFecha.textContent = fmtFecha(doc.receivedAt);
  tr.appendChild(tdFecha);

  // Origen (enviado / recibido)
  const tdOrigen = document.createElement('td');
  const spanOrigen = document.createElement('span');
  const enviado = doc.direction === 'sent';
  spanOrigen.className = 'origen ' + (enviado ? 'enviado' : 'recibido');
  spanOrigen.textContent = enviado ? 'Enviado' : 'Recibido';
  tdOrigen.appendChild(spanOrigen);
  tr.appendChild(tdOrigen);

  // Remitente
  const tdRemitente = document.createElement('td');
  tdRemitente.textContent = enviado ? 'Yo' : (doc.from || doc.remoteJid || '—');
  tr.appendChild(tdRemitente);

  // Nombre y tamaño
  for (const texto of [doc.filename || '—', fmtBytes(doc.size)]) {
    const td = document.createElement('td');
    td.textContent = texto; // textContent: nunca se interpreta HTML
    tr.appendChild(td);
  }

  // Estado
  const tdEstado = document.createElement('td');
  const spanEstado = document.createElement('span');
  spanEstado.className = 'estado ' + (doc.status === 'downloaded' ? 'ok' : 'warn');
  spanEstado.textContent = doc.status === 'downloaded' ? 'Descargado' : 'Pendiente';
  tdEstado.appendChild(spanEstado);
  tr.appendChild(tdEstado);

  // Acciones: vista previa · descargar · imprimir (imprimir descarga automáticamente)
  const tdAcciones = document.createElement('td');
  tdAcciones.className = 'acciones';
  for (const [action, titulo] of [['preview', 'Vista previa'], ['download', 'Descargar'], ['print', 'Imprimir']]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = titulo;
    btn.dataset.id = doc.id;
    btn.dataset.action = action;
    if (procesandoId === doc.id) btn.disabled = true;
    tdAcciones.appendChild(btn);
  }
  tr.appendChild(tdAcciones);
  return tr;
}

function renderTabla(documentos) {
  documentosActuales = Array.isArray(documentos) ? documentos : [];
  const tbody = $('#filas');
  tbody.textContent = '';

  if (!documentosActuales.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 7;
    td.className = 'vacio';
    td.textContent = 'No hay documentos recibidos todavía.';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const doc of documentosActuales) tbody.appendChild(crearFila(doc));
}

function renderPagina() {
  const totalPaginas = Math.max(1, Math.ceil(docsTotal / PAGE));
  if (pagina >= totalPaginas) pagina = totalPaginas - 1;
  $('#pagina-info').textContent = `Página ${pagina + 1} de ${totalPaginas} · ${docsTotal} documento${docsTotal === 1 ? '' : 's'}`;
  $('#btn-prev').disabled = pagina === 0;
  $('#btn-next').disabled = pagina >= totalPaginas - 1;
}

/** Compara el estado anterior y avisa (solo) lo que cambió. */
function detectarNovedades(st, docNuevo) {
  const estadoClave = st.requiresQr ? 'qr' : st.connected ? 'ok' : 'recon';

  if (!primeraCarga) {
    if (ultimoEstadoClave === 'ok' && estadoClave !== 'ok') {
      notificar('Receptor de documentos', 'La conexión con WhatsApp se perdió; se está reconectando…');
    } else if (ultimoEstadoClave === 'recon' && estadoClave === 'ok') {
      notificar('Receptor de documentos', 'Conexión con WhatsApp restablecida.');
    }
    if (docNuevo && docNuevo.id !== ultimoIdNuevo) {
      notificar('Nuevo documento', `De ${docNuevo.from || '—'}: ${docNuevo.filename || '(sin nombre)'}`);
    }
  }

  ultimoEstadoClave = estadoClave;
  if (docNuevo) ultimoIdNuevo = docNuevo.id;
  primeraCarga = false;
}

async function refresh() {
  if (refrescando) return;
  refrescando = true;
  try {
    const tipo = $('#filtro-tipo')?.value || 'todos';
    const [st, data, nuevos] = await Promise.all([
      api('/api/status'),
      api(`/api/documents?limit=${PAGE}&offset=${pagina * PAGE}${ordenAsc ? '&order=asc' : ''}&tipo=${encodeURIComponent(tipo)}`),
      api(`/api/documents?limit=1&offset=0&tipo=${encodeURIComponent(tipo)}`), // el más reciente del filtro, para avisar
    ]);
    renderEstado(st);
    docsTotal = data.total ?? 0;
    renderTabla(data.documents || []);
    renderPagina();
    detectarNovedades(st, nuevos.documents?.[0]);
  } catch (e) {
    setMensaje('Error al actualizar: ' + e.message, true);
  } finally {
    refrescando = false;
  }
}

// ---------------------------------------------------------------------------
// Cola de impresión (un documento a la vez; descarga automática si hace falta)
// ---------------------------------------------------------------------------

function encolar(doc) {
  if (!doc || cola.includes(doc.id) || procesandoId === doc.id) return;
  cola.push(doc.id);
  pintarColaEstado();
  procesarCola();
}

function pintarColaEstado() {
  const enCurso = procesandoId
    ? (documentosActuales.find((d) => d.id === procesandoId)?.filename || procesandoId)
    : null;
  const texto = enCurso
    ? `Imprimiendo: ${enCurso}${cola.length ? ` · en cola: ${cola.length}` : ''}`
    : cola.length ? `En cola: ${cola.length}` : '';
  setMensaje(texto);
}

async function procesarCola() {
  if (procesandoId !== null) return;
  while (cola.length) {
    const id = cola.shift();
    const doc = documentosActuales.find((d) => d.id === id);
    if (!doc) continue;
    procesandoId = id;
    renderTabla(documentosActuales); // deshabilita la fila en curso
    pintarColaEstado();
    try {
      if (doc.status !== 'downloaded') {
        setMensaje(`Descargando ${doc.filename}…`);
        await api(`/api/documents/${encodeURIComponent(id)}/download`, { method: 'POST' });
      }
      setMensaje(`Imprimiendo ${doc.filename}…`);
      const r = await api(`/api/documents/${encodeURIComponent(id)}/print`, { method: 'POST' });
      setMensaje(r.message || 'Solicitud de impresión enviada.');
    } catch (e) {
      setMensaje(e.message, true);
    } finally {
      procesandoId = null;
    }
  }
  renderTabla(documentosActuales);
  pintarColaEstado();
  await refresh();
}

// ---------------------------------------------------------------------------
// Contexto del documento (ventana: 4 antes + hasta 4 después, solo lectura)
// ---------------------------------------------------------------------------

async function abrirContexto(docId) {
  if (!docId) return;
  const panel = $('#contexto-panel');
  const zona = $('#contexto-msgs');
  try {
    const r = await api(`/api/documents/${encodeURIComponent(docId)}/contexto`);
    $('#contexto-titulo').textContent = `Contexto · ${r.filename || 'documento'}`;
    zona.textContent = '';
    const antes = r.before || [];
    const despues = r.after || [];
    if (!antes.length && !despues.length) {
      zona.className = 'vacio';
      zona.textContent = 'Sin mensajes registrados alrededor de este documento todavía (el contexto se guarda desde ahora).';
    } else {
      zona.className = '';
      const burbuja = (m) => {
        const div = document.createElement('div');
        div.className = 'chat-msg' + (m.fromMe ? ' mio' : '');
        const cuerpo = m.kind === 'texto' ? m.text
          : m.kind === 'documento' ? `📄 ${m.filename || 'documento'}${m.text ? ` — ${m.text}` : ''}`
          : m.kind === 'imagen' ? `🖼️ ${m.text || 'imagen'}${m.filename ? ` (${m.filename})` : ''}`
          : m.kind;
        // m.from viene con el nombre/apodo del remitente (resuelto en el servidor)
        const remitente = m.fromMe ? 'Yo' : (m.from || m.remoteJid || '');
        div.textContent = `${fmtHora(m.ts)} · ${remitente}\n${cuerpo}`;
        return div;
      };
      for (const m of antes) zona.appendChild(burbuja(m));
      const marcador = document.createElement('div');
      marcador.className = 'chat-msg destacado';
      marcador.textContent = `${fmtHora(r.receivedAt)} · ${r.direction === 'sent' ? 'Yo' : (r.from || '')}\n📄 ${r.filename || 'documento'} — este documento`;
      zona.appendChild(marcador);
      for (const m of despues) zona.appendChild(burbuja(m));
    }
    panel.hidden = false;
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (e) {
    setMensaje('No se pudo cargar el contexto: ' + e.message, true);
  }
}

// ---------------------------------------------------------------------------
// Vista previa del documento (PDF/imagen en el navegador)
// ---------------------------------------------------------------------------

async function abrirPreview(doc) {
  const panel = $('#preview-panel');
  const zona = $('#preview-contenido');
  $('#preview-titulo').textContent = doc.filename || 'Vista previa';
  $('#preview-imprimir').dataset.id = doc.id;
  zona.textContent = '';
  panel.hidden = false;

  if (doc.status !== 'downloaded') {
    zona.textContent = 'Descargando…';
    try {
      await api(`/api/documents/${encodeURIComponent(doc.id)}/download`, { method: 'POST' });
      await refresh();
    } catch (e) {
      zona.textContent = 'No se pudo descargar: ' + e.message;
      return;
    }
  }

  const ext = (doc.filename || '').split('.').pop().toLowerCase();
  const url = `/api/documents/${encodeURIComponent(doc.id)}/file`;
  if (ext === 'pdf') {
    const iframe = document.createElement('iframe');
    iframe.src = url;
    iframe.title = 'Vista previa';
    zona.appendChild(iframe);
  } else if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = 'Vista previa';
    zona.appendChild(img);
  } else {
    const p = document.createElement('p');
    p.className = 'aviso';
    p.textContent = `Vista previa no disponible para archivos .${ext} (solo PDF e imágenes).`;
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'Abrir en una pestaña nueva';
    p.appendChild(document.createElement('br'));
    p.appendChild(a);
    zona.appendChild(p);
  }
}

// ---------------------------------------------------------------------------
// Actualización de la app desde la web (sin git). El servidor baja el .tar.gz
// oficial de GitHub, copia los archivos y reinicia el servicio.
// ---------------------------------------------------------------------------

async function consultarUpdate() {
  const el = $('#update-estado');
  const btn = $('#btn-update');
  if (!el || !btn) return;
  try {
    const r = await api('/api/update/status');
    if (r.available && r.latest) {
      el.textContent = `Actualización disponible (${String(r.latest.commit).slice(0, 7)})`;
      btn.hidden = false;
    } else if (r.error) {
      el.textContent = '';
      btn.hidden = true;
    } else {
      el.textContent = r.latest ? 'Al día' : '';
      btn.hidden = true;
    }
  } catch { /* el servidor puede no estar listo aún */ }
}

async function actualizarApp() {
  const btn = $('#btn-update');
  const el = $('#update-estado');
  if (!window.confirm('¿Instalar la última versión? El servicio se reiniciará unos segundos.')) return;
  btn.disabled = true;
  el.textContent = 'Actualizando…';
  try {
    const r = await api('/api/update', { method: 'POST' });
    if (!r.restarting) {
      setMensaje('Actualización aplicada. Reiniciá el servicio manualmente para usarla.');
      btn.disabled = false;
      consultarUpdate();
      return;
    }
    setMensaje('Actualizando… el servicio se está reiniciando.');
    const antes = versionActual;
    const inicio = Date.now();
    let cayo = false;
    const listo = await new Promise((resolve) => {
      const t = setInterval(async () => {
        if (Date.now() - inicio > 90000) { clearInterval(t); resolve(false); return; }
        try {
          const st = await api('/api/status');
          // Volvió: o cambió la versión, o el servicio estuvo caído un momento.
          if (cayo || (st.version && st.version !== antes)) { clearInterval(t); resolve(true); }
        } catch { cayo = true; /* todavía reiniciando */ }
      }, 2000);
    });
    if (listo) { location.reload(); return; }
    setMensaje('El servicio no volvió a tiempo. Recargá la página en unos segundos.', true);
    btn.disabled = false;
  } catch (e) {
    setMensaje('No se pudo actualizar: ' + e.message, true);
    btn.disabled = false;
    consultarUpdate();
  }
}

// ---------------------------------------------------------------------------
// Arranque e interacción
// ---------------------------------------------------------------------------

async function principal() {
  let printerGuardada = '';
  try {
    const r = await api('/api/printer');
    printerGuardada = r.printer || '';
  } catch { /* el servidor puede no estar listo aún */ }
  await cargarImpresoras(printerGuardada);

  if ('Notification' in window && Notification.permission === 'default') {
    const btn = $('#btn-notif');
    btn.hidden = false;
    btn.addEventListener('click', async () => {
      try {
        const p = await Notification.requestPermission();
        btn.hidden = p !== 'default';
        if (p === 'granted') setMensaje('Notificaciones activadas. Avisaremos sin molestar.');
      } catch { btn.hidden = false; }
    });
  }

  $('#btn-qr').addEventListener('click', cargarQr);

  // Registro de diagnóstico: permite ver qué está fallando sin abrir archivos.
  $('#btn-logs').addEventListener('click', async () => {
    try {
      const r = await api('/api/debug-log');
      $('#logs-titulo').textContent = `Registro: ${r.file}`;
      $('#logs-contenido').textContent = (r.lines || []).join('\n') || '(sin líneas)';
      $('#logs-panel').hidden = false;
    } catch (e) {
      setMensaje('No se pudo leer el log: ' + e.message, true);
    }
  });
  $('#logs-cerrar').addEventListener('click', () => { $('#logs-panel').hidden = true; });

  // Limpieza manual: borra TODOS los archivos descargados (con confirmación).
  $('#btn-limpiar').addEventListener('click', async () => {
    const okConf = window.confirm(
      '¿Eliminar TODOS los archivos descargados de la máquina?\n\n' +
      'La lista los conserva como "Pendiente" (solo se borran los archivos locales, de cualquier antigüedad).'
    );
    if (!okConf) return;
    try {
      const r = await api('/api/limpiar', { method: 'POST' });
      setMensaje(`Limpieza: ${r.borrados} archivo(s) eliminado(s).`);
      await refresh();
    } catch (e) {
      setMensaje('No se pudo limpiar: ' + e.message, true);
    }
  });

  $('#btn-actualizar').addEventListener('click', () => {
    refresh();
    cargarImpresoras();
  });

  $('#btn-orden').addEventListener('click', () => {
    ordenAsc = !ordenAsc;
    pagina = 0;
    $('#btn-orden').textContent = ordenAsc ? 'Nuevos primero' : 'Antiguos primero';
    refresh();
  });

  $('#filtro-tipo').addEventListener('change', () => {
    pagina = 0;
    guardarFiltro($('#filtro-tipo').value);
    refresh();
  });

  $('#btn-prev').addEventListener('click', () => {
    if (pagina > 0) { pagina--; refresh(); }
  });
  $('#btn-next').addEventListener('click', () => {
    pagina++;
    refresh();
  });

  $('#btn-impresora').addEventListener('click', async () => {
    try {
      await api('/api/printer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printer: $('#impresora').value.trim() }),
      });
      setMensaje('Impresora configurada.');
    } catch (e) {
      setMensaje('No se pudo guardar: ' + e.message, true);
    }
  });

  $('#contexto-cerrar').addEventListener('click', () => { $('#contexto-panel').hidden = true; });
  $('#preview-cerrar').addEventListener('click', () => { $('#preview-panel').hidden = true; });
  $('#preview-imprimir').addEventListener('click', () => {
    const id = $('#preview-imprimir').dataset.id;
    const doc = documentosActuales.find((d) => d.id === id);
    $('#preview-panel').hidden = true;
    encolar(doc);
  });

  $('#filas').addEventListener('click', async (ev) => {
    const tr = ev.target.closest('tr[data-id]');
    const btn = ev.target.closest('button[data-action]');
    if (btn && !btn.disabled) {
      const doc = documentosActuales.find((d) => d.id === btn.dataset.id);
      if (!doc) return;
      if (btn.dataset.action === 'print') {
        encolar(doc);
      } else if (btn.dataset.action === 'download') {
        btn.disabled = true;
        try {
          const r = await api(`/api/documents/${encodeURIComponent(doc.id)}/download`, { method: 'POST' });
          setMensaje(`Descargado: ${r.fileName}`);
          await refresh();
        } catch (e) {
          setMensaje(e.message, true);
          btn.disabled = false;
        }
      } else if (btn.dataset.action === 'preview') {
        await abrirPreview(doc);
      }
      return;
    }
    if (tr && !btn) abrirContexto(tr.dataset.id);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh(); // al volver a la pestaña, actualiza sin esperar el poll
  });

  // Restaurar el filtro "Tipo" guardado por el navegador (si el valor ya no
  // corresponde a una opción del <select>, queda en "Todos").
  const selFiltro = $('#filtro-tipo');
  if (selFiltro) {
    selFiltro.value = leerFiltro();
    if (!selFiltro.value) selFiltro.value = 'todos';
  }

  // Actualización de la app (el botón aparece solo si hay una versión nueva).
  const btnUpdate = $('#btn-update');
  if (btnUpdate) {
    btnUpdate.addEventListener('click', actualizarApp);
    consultarUpdate();
    setInterval(consultarUpdate, 5 * 60 * 1000);
  }

  await refresh();
  setInterval(refresh, 5000); // refresco automático cada 5 s
}

principal();
