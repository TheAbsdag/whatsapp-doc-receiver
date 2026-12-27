'use strict';

import { crearColaImpresion } from './queue.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const PAGE = 25; // elementos por página
const CLAVE_FILTRO = 'wdr.filtroTipo';
const TIPOS = ['todos', 'pdf', 'imagen', 'otros'];
const ORIGENES = ['recibido', 'ambos', 'enviado'];
const FILTRO_TIPO_LABEL = { todos: 'Todos', pdf: 'PDF', imagen: 'Imágenes', otros: 'Otros' };
const TIPO_LABEL = { pdf: 'PDF', imagen: 'Imagen', otros: 'Otros' };
const ORIGEN_LABEL = { recibido: 'Recibido', enviado: 'Enviado' };

const ICONOS = {
  pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3.5h7l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5Z"/><path d="M14 3.5V8h4"/><path d="M8.8 16.7v-4h1.3a1.2 1.2 0 0 1 1.2 1.2v1.2a1.2 1.2 0 0 1-1.2 1.2H8.8m4.9-4h1.1a1.5 1.5 0 0 1 1.5 1.5v1a1.5 1.5 0 0 1-1.5 1.5h-1.1v-4Zm4.2 4v-4h2.2m-2.2 2h1.7"/></svg>',
  imagen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.4"/><path d="m20.5 15-4.3-4.3L7 19.5"/></svg>',
  otros: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3.5h7l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5Z"/><path d="M14 3.5V8h4"/><path d="M9 12.2h6M9 15.2h6M9 18.2h3.5"/></svg>',
  recibido: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 7 7.5 16.5"/><path d="M7.5 9.5v7h7"/></svg>',
  enviado: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 16.5 7.5"/><path d="M9 7.5h7.5v7"/></svg>',
  printer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 8V4h10v4"/><rect x="4" y="8" width="16" height="9" rx="2"/><path d="M7 14h10v6H7z"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5a4.5 4.5 0 0 1-.7-8.95 6 6 0 0 1 11.55 1.5A3.75 3.75 0 0 1 17.3 18.5H7Z"/><path d="M12 11.5v5m0 0-2-2m2 2 2-2"/></svg>',
  device: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5.5a1.5 1.5 0 0 1 1.5-1.5h11A1.5 1.5 0 0 1 19 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-13Z"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>',
};

// ---------------------------------------------------------------------------
// Fechas: día local del dispositivo y ciclo de reloj 12/24 h que expone.
// ---------------------------------------------------------------------------
const LOCALE = 'es-CO';
const relojDispositivo = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).resolvedOptions();
const cicloDispositivo = relojDispositivo.hourCycle || (relojDispositivo.hour12 ? 'h12' : 'h23');
const es12Horas = cicloDispositivo === 'h11' || cicloDispositivo === 'h12';
const timeFmt = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', hourCycle: es12Horas ? 'h12' : 'h23' });
const longDateFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDateTimeFmt = new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: es12Horas ? 'h12' : 'h23' });
const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
const numeroFmt = new Intl.NumberFormat('es-CO');
const zona = Intl.DateTimeFormat().resolvedOptions().timeZone || 'zona local';
const ETIQUETA_RELOJ = es12Horas ? '12 h' : '24 h';

function fechaDe(iso) {
  const d = new Date(iso || 0);
  return Number.isNaN(d.getTime()) ? new Date(0) : d;
}
const fmtHora = (iso) => shortDateTimeFmt.format(fechaDe(iso));
const fmtHoraSolo = (date) => timeFmt.format(date);
const claveDia = (date) => dayKeyFmt.format(date);

function encabezadoDia(date) {
  const ahora = new Date();
  const hoyClave = claveDia(ahora);
  const ayerClave = claveDia(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1));
  const clave = claveDia(date);
  const largo = longDateFmt.format(date);
  if (clave === hoyClave) return { visual: `Hoy · ${largo}`, accesible: `Hoy, ${largo}` };
  if (clave === ayerClave) return { visual: `Ayer · ${largo}`, accesible: `Ayer, ${largo}` };
  return { visual: largo.charAt(0).toUpperCase() + largo.slice(1), accesible: largo };
}

function selloCompleto(date) {
  return `${longDateFmt.format(date)}, ${fmtHoraSolo(date)}`;
}

// ---------------------------------------------------------------------------
// Formato y estado
// ---------------------------------------------------------------------------
function esc(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function fmtBytes(n) {
  if (typeof n !== 'number' && !n) return '—';
  if (n < 1024) return `${n} B`;
  const unidades = ['KB', 'MB', 'GB'];
  let v = n;
  let i = -1;
  do { v /= 1024; i++; } while (v >= 1024 && i < unidades.length - 1);
  return `${v.toFixed(1)} ${unidades[i]}`;
}

function tipoDe(doc) {
  const mime = String(doc.mime || '').toLowerCase();
  const ext = String(doc.filename || '').toLowerCase().split('.').pop();
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'imagen';
  return 'otros';
}

function origenDe(doc) { return doc.direction === 'sent' ? 'enviado' : 'recibido'; }
function extDe(doc) { return String(doc.filename || '').split('.').pop().toLowerCase(); }
function urlArchivo(doc) { return `/api/documents/${encodeURIComponent(doc.id)}/file`; }
function nombreRemitente(doc) {
  return doc.direction === 'sent' ? 'Enviado por ti' : (doc.from || doc.remoteJid || '—');
}

function leerFiltro() {
  try {
    const guardado = localStorage.getItem(CLAVE_FILTRO) || 'todos';
    return TIPOS.includes(guardado) ? guardado : 'todos';
  } catch { return 'todos'; }
}
function guardarFiltro(valor) {
  try { localStorage.setItem(CLAVE_FILTRO, valor); } catch { /* sin almacenamiento: solo esta sesión */ }
}

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data;
}

let toastTimer = null;
function mostrarToast(texto, esError = false) {
  const el = $('#toast');
  el.textContent = texto;
  el.className = 'toast' + (esError ? ' error' : '');
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4800);
}
function setMensaje(texto, esError = false) {
  const el = $('#mensaje');
  el.textContent = texto || '';
  if (texto) mostrarToast(texto, esError);
}

function notificar(titulo, cuerpo) {
  mostrarToast(`${titulo}: ${cuerpo}`);
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification(titulo, { body: cuerpo }); } catch { /* el navegador puede bloquearla */ }
  }
}

// ---------------------------------------------------------------------------
// Estado de la lista y filtros
// ---------------------------------------------------------------------------
const state = {
  tipo: leerFiltro(),
  origen: 'ambos',
  q: '',
  orden: 'desc',
  pagina: 0,
  docsTotal: 0,
  docs: [],
};
let refrescando = false;
let refrescoPendiente = false;
let primeraCarga = true;
let ultimoIdNuevo = null;
let ultimoEstadoClave = null;
let silenciarNovedad = false;
let versionActual = '';
let busquedaTimer = null;
let impresoraGuardada = '';
let contextoDocId = null;
let contextoDoc = null;
let contextoDescargando = false;
let contextoSolicitud = 0;
let focoContexto = null;
let previewDocId = null;
let previewDoc = null;
let focoPreview = null;
let mensajeUltimoTrabajo = '';
const focosModales = new Map();
const descargasEnCurso = new Map();

function paramsDocumentos({ limit = PAGE, offset = state.pagina * PAGE, tipo = state.tipo, origen = state.origen, q = state.q, orden = state.orden } = {}) {
  const p = new URLSearchParams();
  p.set('limit', String(limit));
  p.set('offset', String(offset));
  p.set('tipo', tipo);
  p.set('origen', origen);
  if (orden === 'asc') p.set('order', 'asc');
  const termino = String(q || '').trim();
  if (termino) p.set('q', termino);
  return p;
}

async function fetchDocumentos(extra = {}) {
  return api(`/api/documents?${paramsDocumentos(extra)}`);
}

function hayCapaAbierta() {
  return ['#contexto-panel', '#preview-panel', '#sistema-panel', '#impresora-panel', '#logs-panel']
    .some((sel) => { const el = $(sel); return el && !el.hidden; });
}
function sincronizarBloqueo() {
  document.body.classList.toggle('modal-open', hayCapaAbierta());
}

function actualizarEstadoControles() {
  for (const btn of $$('#tipoGroup [data-tipo]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.tipo === state.tipo));
  }
  for (const btn of $$('#origenGroup [data-origen]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.origen === state.origen));
  }
  const sucio = state.tipo !== 'todos' || state.origen !== 'ambos' || state.q.trim() !== '';
  $('#btn-limpiar-filtros').hidden = !sucio;
  $('#orden').value = state.orden;
}

function aplicarConteos(counts) {
  if (!counts) return;
  const poner = (clave, valor) => {
    const el = document.querySelector(`[data-count="${clave}"]`);
    if (el) el.textContent = String(valor ?? 0);
  };
  for (const tipo of TIPOS) poner(`tipo-${tipo}`, counts.tipo?.[tipo] ?? 0);
  for (const origen of ORIGENES) poner(`origen-${origen}`, counts.origen?.[origen] ?? 0);
}

// ---------------------------------------------------------------------------
// Estado de conexión, QR, impresoras y actualización
// ---------------------------------------------------------------------------
function renderEstado(st) {
  versionActual = st.version || versionActual;
  const el = $('#estado');
  let clave;
  if (st.requiresQr) {
    el.textContent = 'Desconectado (requiere QR)';
    el.className = 'status-pill bad';
    clave = 'qr';
  } else if (st.connected) {
    el.textContent = 'Conectado';
    el.className = 'status-pill ok';
    clave = 'ok';
  } else {
    el.textContent = 'Reconectando…';
    el.className = 'status-pill warn';
    clave = 'recon';
  }
  const ver = $('#version-app');
  if (ver) ver.textContent = st.version ? `v${st.version}` : '';
  $('#qr-panel').hidden = !st.requiresQr;
  if (st.requiresQr) cargarQr();
  return clave;
}

async function cargarQr() {
  try {
    const { qrBase64 } = await api('/api/qr');
    $('#qr-img').src = 'data:image/png;base64,' + qrBase64;
    $('#qr-img').hidden = false;
    $('#qr-msg').textContent = '';
  } catch {
    $('#qr-img').hidden = true;
    $('#qr-msg').textContent = 'Aún no hay QR disponible; la conexión se está preparando (revisa el sistema o los logs si persiste).';
  }
}

async function solicitarQr() {
  try {
    const st = await api('/api/status');
    renderEstado(st);
    if (!st.requiresQr) {
      mostrarToast(st.connected ? 'WhatsApp ya está conectado.' : 'La conexión se está preparando; inténtalo en unos segundos.');
      return;
    }
    await cargarQr();
    $('#qr-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    setMensaje('No se pudo consultar la conexión: ' + e.message, true);
  }
}

function actualizarEtiquetaImpresora() {
  const sel = $('#impresora');
  const opt = sel.options[sel.selectedIndex];
  const valor = sel.value;
  $('#impresora-actual').textContent = valor
    ? (opt ? opt.textContent.replace(' (no disponible)', '') : valor)
    : 'Predeterminada del sistema';
}

async function cargarImpresoras(seleccion) {
  const sel = $('#impresora');
  const actual = seleccion !== undefined ? seleccion : sel.value;
  let lista = [];
  let error = '';
  try {
    const r = await api('/api/printers');
    lista = r.printers || [];
    error = r.error || '';
  } catch (e) { error = e.message; }
  sel.textContent = '';
  sel.appendChild(new Option('(Por defecto — impresora del sistema)', ''));
  for (const nombre of lista) sel.appendChild(new Option(nombre, nombre));
  if (actual && ![...sel.options].some((o) => o.value === actual)) {
    sel.appendChild(new Option(`${actual} (no disponible)`, actual));
  }
  sel.value = actual;
  $('#impresoras-aviso').textContent = error ? `No se pudo detectar impresoras: ${error}` : '';
  actualizarEtiquetaImpresora();
}

function pintarEstadoUpdate(r) {
  const el = $('#update-estado');
  const btn = $('#btn-update');
  const dot = $('#update-dot');
  if (!el || !btn) return;
  if (r.available && r.latest) {
    el.textContent = `Actualización disponible (${String(r.latest.commit).slice(0, 7)})`;
    btn.hidden = false;
    if (dot) dot.hidden = false;
  } else if (r.error) {
    el.textContent = 'No se pudo comprobar la actualización.';
    btn.hidden = true;
    if (dot) dot.hidden = true;
  } else {
    el.textContent = r.latest ? 'Al día' : '';
    btn.hidden = true;
    if (dot) dot.hidden = true;
  }
}

async function consultarUpdate() {
  try {
    pintarEstadoUpdate(await api('/api/update/status'));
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
      el.textContent = 'Actualización aplicada. Reinicia el servicio manualmente para usarla.';
      btn.disabled = false;
      consultarUpdate();
      return;
    }
    const antes = versionActual;
    const inicio = Date.now();
    let cayo = false;
    const listo = await new Promise((resolve) => {
      const timer = setInterval(async () => {
        if (Date.now() - inicio > 90000) { clearInterval(timer); resolve(false); return; }
        try {
          const st = await api('/api/status');
          if (cayo || (st.version && st.version !== antes)) { clearInterval(timer); resolve(true); }
        } catch { cayo = true; }
      }, 2000);
    });
    if (listo) { location.reload(); return; }
    el.textContent = 'El servicio no volvió a tiempo. Recarga la página en unos segundos.';
    setMensaje('El servicio no volvió a tiempo al actualizar.', true);
    btn.disabled = false;
  } catch (e) {
    el.textContent = 'No se pudo actualizar: ' + e.message;
    setMensaje('No se pudo actualizar: ' + e.message, true);
    btn.disabled = false;
    consultarUpdate();
  }
}

// ---------------------------------------------------------------------------
// Cola de impresión (FIFO) y botones de impresión
// ---------------------------------------------------------------------------
function estadoImpresionDoc(id) {
  const e = cola.estado();
  if (e.actual && e.actual.id === id) return 'printing';
  if (e.pendientes.some((d) => d.id === id)) return 'queued';
  return null;
}

function labelImpresion(id) {
  const est = estadoImpresionDoc(id);
  return est === 'printing' ? 'Imprimiendo…' : est === 'queued' ? 'En cola…' : 'Imprimir';
}

function actualizarBotonesImpresion() {
  for (const btn of $$('#lista [data-accion="imprimir"]')) {
    const est = estadoImpresionDoc(btn.dataset.id);
    btn.disabled = !!est;
    btn.innerHTML = `${ICONOS.printer}${esc(labelImpresion(btn.dataset.id))}`;
  }
  actualizarBotonesVista();
}

function actualizarBotonesVista() {
  const descargando = (id) => descargasEnCurso.has(id) || (id === contextoDocId && contextoDescargando);
  const pintar = (btn, doc, requiereListo = false) => {
    if (!btn || !doc) return;
    const est = estadoImpresionDoc(doc.id);
    btn.disabled = !!est || descargando(doc.id) || (requiereListo && doc.status !== 'downloaded');
    btn.innerHTML = `${ICONOS.printer}${esc(labelImpresion(doc.id))}`;
  };
  if (!$('#contexto-imprimir')) return;
  pintar($('#contexto-imprimir'), contextoDoc, true);
  pintar($('#preview-imprimir'), previewDoc, true);
  if ($('#preview-ampliar')) {
    const enCurso = !contextoDoc || descargando(contextoDoc.id);
    $('#preview-ampliar').disabled = enCurso || contextoDoc.status !== 'downloaded';
    $('#contexto-descargar').disabled = enCurso;
  }
}

function pintarCola(e) {
  const total = e.total || 0;
  $('#cola-count').textContent = String(total);
  const tray = $('#cola-tray');
  tray.hidden = total === 0;
  if (total > 0) {
    const pendientes = e.pendientes.length;
    if (e.actual) {
      $('#cola-tray-texto').innerHTML = `<strong>${esc(e.actual.filename || 'Documento')}</strong>${pendientes ? ` · ${pendientes} en cola` : ' · imprimiendo'}`;
    } else {
      $('#cola-tray-texto').innerHTML = `<strong>${pendientes} documento${pendientes === 1 ? '' : 's'}</strong> en cola`;
    }
    $('#cola-vaciar').hidden = pendientes === 0;
  }
  actualizarBotonesImpresion();
}

function asegurarDescarga(doc) {
  const id = doc.id;
  if (descargasEnCurso.has(id)) return descargasEnCurso.get(id);
  const promesa = (async () => {
    const r = await api(`/api/documents/${encodeURIComponent(id)}/download`, { method: 'POST' });
    actualizarDocLocal(id, { status: 'downloaded' });
    return r;
  })();
  descargasEnCurso.set(id, promesa);
  const terminar = () => {
    if (descargasEnCurso.get(id) === promesa) descargasEnCurso.delete(id);
    actualizarBotonesVista();
  };
  promesa.then(terminar, terminar);
  return promesa;
}

const cola = crearColaImpresion({
  procesar: async (doc) => {
    if (doc.status !== 'downloaded' || descargasEnCurso.has(doc.id)) await asegurarDescarga(doc);
    const pedirImpresion = () => api(`/api/documents/${encodeURIComponent(doc.id)}/print`, { method: 'POST' });
    let r;
    try {
      r = await pedirImpresion();
    } catch (e) {
      // El archivo pudo borrarse después de encolar (limpieza manual/automática).
      if (!/no está descargado/i.test(e.message || '')) throw e;
      actualizarDocLocal(doc.id, { status: 'pending' });
      await asegurarDescarga({ ...doc, status: 'pending' });
      r = await pedirImpresion();
    }
    mensajeUltimoTrabajo = r.message || 'Solicitud de impresión enviada.';
  },
  alCambiar: pintarCola,
});

function finalizarTrabajo(doc, ok, error) {
  if (ok) setMensaje(mensajeUltimoTrabajo || `Impresión enviada: ${doc.filename}`);
  else setMensaje(error?.message || `No se pudo imprimir ${doc.filename}`, true);
}

function encolarDesdeFila(doc) {
  const agregado = cola.agregar(doc, (ok, error) => {
    finalizarTrabajo(doc, ok, error);
    void refresh();
  });
  if (!agregado) actualizarBotonesImpresion();
}

function imprimirDesdeVista(doc) {
  if (!doc) return;
  const agregado = cola.agregar(doc, (ok, error) => {
    const cerrarPreviewAqui = previewDocId === doc.id;
    const cerrarContextoAqui = contextoDocId === doc.id;
    if (cerrarPreviewAqui) cerrarPreview({ restaurarFoco: false });
    if (cerrarContextoAqui) cerrarContexto({ restaurarFoco: false });
    finalizarTrabajo(doc, ok, error);
    if (cerrarPreviewAqui || cerrarContextoAqui) void volverALista(doc.id);
    else void refresh();
  });
  if (!agregado) actualizarBotonesVista();
}

async function volverALista(docId) {
  await refresh();
  if (hayCapaAbierta()) return;
  const boton = $$('#lista [data-accion="preview"]').find((b) => b.dataset.id === docId);
  if (boton) boton.focus();
  else $('#busqueda')?.focus();
}

// ---------------------------------------------------------------------------
// Render de lista, días y paginación
// ---------------------------------------------------------------------------
function actualizarDocLocal(id, patch) {
  const i = state.docs.findIndex((d) => d.id === id);
  if (i >= 0) state.docs[i] = { ...state.docs[i], ...patch };
  if (contextoDoc && contextoDoc.id === id) contextoDoc = { ...contextoDoc, ...patch };
  if (previewDoc && previewDoc.id === id) previewDoc = { ...previewDoc, ...patch };
  if (state.docs.length) renderLista(state.docs);
}

function filaHTML(doc) {
  const tipo = tipoDe(doc);
  const origen = origenDe(doc);
  const fecha = fechaDe(doc.receivedAt);
  const hora = fmtHoraSolo(fecha);
  const dia = encabezadoDia(fecha);
  const listo = doc.status === 'downloaded';
  const estadoLabel = listo ? 'En este equipo' : 'Solo en WhatsApp';
  const estadoTitle = listo
    ? 'El archivo está guardado en este equipo'
    : 'Se descargará desde WhatsApp al abrir o imprimir';
  const enCola = estadoImpresionDoc(doc.id);
  const remitente = nombreRemitente(doc);
  return `
    <article class="doc-row" data-id="${esc(doc.id)}" title="Abrir vista previa y contexto">
      <div class="type-icon ${tipo}" aria-hidden="true">${ICONOS[tipo]}</div>
      <div class="doc-main">
        <button class="file-link" type="button" data-accion="preview" data-id="${esc(doc.id)}" title="Abrir vista previa y contexto">${esc(doc.filename || '—')}</button>
        <div class="file-meta">
          <span>${TIPO_LABEL[tipo]}</span><span class="dot" aria-hidden="true"></span>
          <span class="file-size">${esc(fmtBytes(doc.size))}</span>
        </div>
      </div>
      <div class="origin-block">
        <span class="origin-pill ${origen}">${ICONOS[origen]}${ORIGEN_LABEL[origen]}</span>
        <span class="origin-name" title="${esc(remitente)}">${origen === 'recibido' ? 'De ' : ''}${esc(remitente)}</span>
      </div>
      <div class="time-block">
        <time datetime="${esc(doc.receivedAt || '')}" title="${esc(selloCompleto(fecha))}" aria-label="${esc(dia.accesible + ', ' + hora)}">${esc(hora)}</time>
        <small>${ETIQUETA_RELOJ}</small>
      </div>
      <span class="file-state${listo ? ' ready' : ''}" title="${esc(estadoTitle)}">${listo ? ICONOS.device : ICONOS.cloud}${estadoLabel}</span>
      <div class="row-actions">
        <button class="btn btn-primary" type="button" data-accion="imprimir" data-id="${esc(doc.id)}"${enCola ? ' disabled' : ''}>${ICONOS.printer}${esc(labelImpresion(doc.id))}</button>
        <button class="btn" type="button" data-accion="preview" data-id="${esc(doc.id)}">Vista previa</button>
      </div>
    </article>`;
}

function renderLista(documentos) {
  const root = $('#lista');
  const vacio = $('#vacio');
  if (!documentos.length) {
    root.textContent = '';
    vacio.hidden = false;
    const sucio = state.tipo !== 'todos' || state.origen !== 'ambos' || state.q.trim() !== '';
    const texto = state.q.trim()
      ? `No encontramos archivos ni remitentes que coincidan con “${state.q.trim()}”.`
      : sucio
        ? 'Prueba con otro tipo de archivo o cambia el origen entre Recibidos, Ambos y Enviados.'
        : 'Aún no hay documentos registrados. Cuando llegue un archivo por WhatsApp aparecerá aquí.';
    $('#vacio-texto').textContent = texto;
    $('#vacio-limpiar').hidden = !sucio;
    return;
  }
  vacio.hidden = true;
  const grupos = new Map();
  for (const doc of documentos) {
    const fecha = fechaDe(doc.receivedAt);
    const key = claveDia(fecha);
    if (!grupos.has(key)) grupos.set(key, { fecha, docs: [] });
    grupos.get(key).docs.push(doc);
  }
  root.innerHTML = [...grupos.values()].map(({ fecha, docs }) => {
    const encabezado = encabezadoDia(fecha);
    return `
      <section class="day-group">
        <div class="day-heading">
          <h3>${esc(encabezado.visual)}</h3>
          <span>${docs.length} documento${docs.length === 1 ? '' : 's'}</span>
        </div>
        <div class="day-card">${docs.map(filaHTML).join('')}</div>
      </section>`;
  }).join('');
}

function renderResumen(data) {
  const total = data.total ?? 0;
  const mostrados = data.documents?.length ?? 0;
  const offset = data.offset ?? state.pagina * PAGE;
  const partes = [];
  if (!total) {
    partes.push('<strong>0 documentos</strong>');
  } else {
    partes.push(`Mostrando ${offset + 1}–${offset + mostrados} de <strong>${numeroFmt.format(total)}</strong> documento${total === 1 ? '' : 's'}`);
  }
  if (state.tipo !== 'todos') partes.push(FILTRO_TIPO_LABEL[state.tipo]);
  if (state.origen !== 'ambos') partes.push(state.origen === 'recibido' ? 'Recibidos' : 'Enviados');
  if (state.q.trim()) partes.push(`“${esc(state.q.trim())}”`);
  $('#resumen').innerHTML = partes.join(' · ');
}

function renderPagina() {
  const paginador = $('.paginador');
  paginador.hidden = state.docsTotal === 0;
  const totalPaginas = Math.max(1, Math.ceil(state.docsTotal / PAGE));
  if (state.pagina >= totalPaginas) state.pagina = totalPaginas - 1;
  $('#pagina-info').textContent = `Página ${state.pagina + 1} de ${totalPaginas} · ${numeroFmt.format(state.docsTotal)} documento${state.docsTotal === 1 ? '' : 's'}`;
  $('#btn-prev').disabled = state.pagina === 0;
  $('#btn-next').disabled = state.pagina >= totalPaginas - 1;
}

function capturarFocoLista() {
  const el = document.activeElement;
  if (!el || !$('#lista').contains(el) || !el.dataset.accion) return null;
  return { accion: el.dataset.accion, id: el.dataset.id };
}

function restaurarFocoLista(foco) {
  if (!foco) return;
  const boton = $$('#lista button[data-accion]').find(
    (b) => b.dataset.accion === foco.accion && b.dataset.id === foco.id && !b.disabled,
  );
  if (boton) boton.focus({ preventScroll: true });
}

function detectarNovedades(st, docNuevo) {
  const estadoClave = st.requiresQr ? 'qr' : st.connected ? 'ok' : 'recon';
  if (!primeraCarga) {
    if (ultimoEstadoClave === 'ok' && estadoClave !== 'ok') {
      notificar('Receptor de documentos', 'La conexión con WhatsApp se perdió; se está reconectando…');
    } else if (ultimoEstadoClave === 'recon' && estadoClave === 'ok') {
      notificar('Receptor de documentos', 'Conexión con WhatsApp restablecida.');
    }
    if (docNuevo && docNuevo.id !== ultimoIdNuevo && !silenciarNovedad) {
      notificar('Nuevo documento', `De ${docNuevo.from || '—'}: ${docNuevo.filename || '(sin nombre)'}`);
    }
  }
  ultimoEstadoClave = estadoClave;
  if (docNuevo) ultimoIdNuevo = docNuevo.id;
  silenciarNovedad = false;
  primeraCarga = false;
}

async function refresh({ auto = false } = {}) {
  if (refrescando) {
    // Un cambio de filtro/búsqueda mientras hay una consulta en curso no se
    // pierde: al terminar la actual, se repite con el estado más reciente.
    if (!auto) refrescoPendiente = true;
    return;
  }
  if (auto && (hayCapaAbierta() || $('#busqueda') === document.activeElement)) return;
  refrescando = true;
  try {
    const [st, data, nuevos] = await Promise.all([
      api('/api/status'),
      fetchDocumentos(),
      // La novedad se detecta sobre el historial completo, sin los filtros ni
      // el orden de la vista actual (si no, con "antiguos primero" no avisa).
      fetchDocumentos({ limit: 1, offset: 0, tipo: 'todos', origen: 'ambos', q: '', orden: 'desc' }),
    ]);
    const focoLista = capturarFocoLista();
    state.docsTotal = data.total ?? 0;
    state.docs = data.documents || [];
    renderEstado(st);
    aplicarConteos(data.counts);
    actualizarEstadoControles();
    renderResumen(data);
    renderLista(state.docs);
    restaurarFocoLista(focoLista);
    renderPagina();
    detectarNovedades(st, nuevos.documents?.[0]);
  } catch (e) {
    setMensaje('Error al actualizar: ' + e.message, true);
  } finally {
    refrescando = false;
    if (refrescoPendiente) {
      refrescoPendiente = false;
      void refresh();
    }
  }
}

function limpiarFiltros() {
  state.tipo = 'todos';
  state.origen = 'ambos';
  state.q = '';
  state.orden = 'desc';
  state.pagina = 0;
  $('#busqueda').value = '';
  guardarFiltro('todos');
  actualizarEstadoControles();
  silenciarNovedad = true;
  refresh();
}

// ---------------------------------------------------------------------------
// Panel lateral de vista previa + contexto
// ---------------------------------------------------------------------------
function puedeAbrirEnGrande(doc) {
  return !!doc && doc.status === 'downloaded' && !contextoDescargando && !descargasEnCurso.has(doc.id);
}

function construirPreviewArchivo(doc, { enlaceExterno = true } = {}) {
  const tipo = tipoDe(doc);
  const url = urlArchivo(doc);
  if (tipo === 'pdf') {
    const iframe = document.createElement('iframe');
    iframe.src = url;
    iframe.title = `Vista previa de ${doc.filename || 'documento'}`;
    return iframe;
  }
  if (tipo === 'imagen') {
    const img = document.createElement('img');
    img.src = url;
    img.alt = `Vista previa de ${doc.filename || 'documento'}`;
    return img;
  }
  const caja = document.createElement('div');
  caja.className = 'preview-message';
  const texto = document.createElement('p');
  texto.textContent = `Vista previa no disponible para archivos .${extDe(doc) || 'desconocidos'} (solo PDF e imágenes).`;
  caja.appendChild(texto);
  if (enlaceExterno) {
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.target = '_blank';
    enlace.rel = 'noopener';
    enlace.className = 'btn';
    enlace.textContent = 'Abrir en una pestaña nueva';
    caja.appendChild(enlace);
  }
  return caja;
}

function actualizarAforoPreview(doc, clickeable) {
  const cont = $('#contexto-preview');
  const ayuda = $('#preview-ayuda');
  if (clickeable) {
    cont.setAttribute('role', 'button');
    cont.tabIndex = 0;
    cont.setAttribute('aria-label', `Ver en grande: ${doc.filename || 'documento'}`);
    cont.title = 'Haz clic para ver en grande';
  } else {
    cont.removeAttribute('role');
    cont.removeAttribute('tabindex');
    cont.removeAttribute('aria-label');
    cont.removeAttribute('title');
  }
  if (ayuda) {
    ayuda.textContent = clickeable
      ? 'Haz clic en la vista previa para verla en grande.'
      : doc
        ? contextoDescargando
          ? 'Puedes revisarlo en grande cuando termine la descarga.'
          : 'Cuando la descarga termine, pulsa la vista previa para verla en grande.'
        : 'Puedes revisarlo en grande antes de imprimir.';
  }
}

function mostrarPreviewDrawer(doc) {
  const cont = $('#contexto-preview');
  cont.textContent = '';
  if (!doc) {
    actualizarAforoPreview(null, false);
    return;
  }
  const clickeable = puedeAbrirEnGrande(doc);
  actualizarAforoPreview(doc, clickeable);
  if (!clickeable) {
    const p = document.createElement('p');
    p.className = 'aviso';
    p.textContent = contextoDescargando
      ? 'Descargando vista previa…'
      : 'La vista previa aún no está descargada. Usa “Descargar” para intentarlo de nuevo.';
    cont.appendChild(p);
    return;
  }
  cont.appendChild(construirPreviewArchivo(doc, { enlaceExterno: false }));
}

function actualizarBotonesDrawer() {
  actualizarBotonesVista();
}

function agregarBurbuja(contenedor, m, esMarcador = false) {
  const div = document.createElement('div');
  div.className = 'bubble' + (m.fromMe ? ' mine' : '') + (esMarcador ? ' destacado' : '');
  const time = document.createElement('time');
  const remitente = m.fromMe ? 'Tú' : (m.from || m.remoteJid || '');
  time.textContent = `${fmtHora(m.ts)}${remitente ? ` · ${remitente}` : ''}`;
  const p = document.createElement('p');
  let cuerpo;
  if (esMarcador) cuerpo = `📄 ${m.filename || 'documento'} — este documento`;
  else if (m.kind === 'texto') cuerpo = m.text || '';
  else if (m.kind === 'documento') cuerpo = `📄 ${m.filename || 'documento'}${m.text ? ` — ${m.text}` : ''}`;
  else if (m.kind === 'imagen') cuerpo = `🖼️ ${m.text || 'imagen'}${m.filename ? ` (${m.filename})` : ''}`;
  else cuerpo = m.kind || '';
  p.textContent = cuerpo;
  div.append(time, p);
  contenedor.appendChild(div);
}

function renderContexto(r) {
  const cont = $('#contexto-msgs');
  cont.textContent = '';
  cont.className = 'context-list';
  const antes = r.before || [];
  const despues = r.after || [];
  if (!antes.length && !despues.length) {
    const p = document.createElement('p');
    p.className = 'context-empty';
    p.textContent = 'Sin mensajes registrados alrededor de este documento todavía (el contexto se guarda desde ahora).';
    cont.appendChild(p);
    return;
  }
  for (const m of antes) agregarBurbuja(cont, m);
  agregarBurbuja(cont, {
    fromMe: r.direction === 'sent',
    from: r.from || '',
    ts: r.receivedAt,
    filename: r.filename,
  }, true);
  for (const m of despues) agregarBurbuja(cont, m);
}

function iniciarPanelContexto(doc) {
  const yaAbierto = !$('#contexto-panel').hidden;
  if (!yaAbierto) focoContexto = document.activeElement;
  contextoDocId = doc.id;
  contextoDoc = { ...doc };
  $('#contexto-titulo').textContent = doc.filename || 'Documento';
  const tipo = tipoDe(doc);
  $('#contexto-tipo').className = `type-icon ${tipo}`;
  $('#contexto-tipo').innerHTML = ICONOS[tipo];
  $('#contexto-imprimir').dataset.id = doc.id;
  $('#preview-ampliar').dataset.id = doc.id;
  $('#contexto-descargar').dataset.id = doc.id;
  $('#contexto-aviso').hidden = true;
  $('#contexto-aviso').textContent = '';
  $('#contexto-msgs').textContent = '';
  $('#contexto-msgs').className = 'context-list';
  $('#contexto-panel').hidden = false;
  $('#contexto-scrim').hidden = false;
  sincronizarBloqueo();
  actualizarBotonesDrawer();
  mostrarPreviewDrawer(doc);
  if (!yaAbierto) $('#contexto-panel').focus({ preventScroll: true });
}

async function abrirContexto(docId) {
  const base = state.docs.find((d) => d.id === docId) || (contextoDoc?.id === docId ? contextoDoc : null);
  if (!base) return;
  iniciarPanelContexto(base);
  const token = ++contextoSolicitud;

  try {
    const r = await api(`/api/documents/${encodeURIComponent(docId)}/contexto`);
    if (token !== contextoSolicitud) return;
    renderContexto(r);
  } catch (e) {
    if (token !== contextoSolicitud) return;
    const cont = $('#contexto-msgs');
    cont.textContent = '';
    const p = document.createElement('p');
    p.className = 'context-empty';
    p.textContent = 'No se pudo cargar el contexto: ' + e.message;
    cont.appendChild(p);
  }

  const actual = contextoDoc || base;
  if (actual.status === 'downloaded' && !descargasEnCurso.has(docId)) {
    mostrarPreviewDrawer(actual);
    actualizarBotonesDrawer();
    return;
  }

  contextoDescargando = true;
  $('#contexto-aviso').hidden = false;
  $('#contexto-aviso').textContent = 'Descargando vista previa…';
  mostrarPreviewDrawer(actual);
  actualizarBotonesDrawer();
  try {
    await asegurarDescarga(actual);
    if (token !== contextoSolicitud) return;
    const docActualizado = contextoDoc || actual;
    mostrarPreviewDrawer(docActualizado);
  } catch (e) {
    if (token !== contextoSolicitud) return;
    $('#contexto-aviso').hidden = false;
    $('#contexto-aviso').textContent = 'No se pudo descargar: ' + e.message;
    mostrarPreviewDrawer(actual);
  } finally {
    if (token === contextoSolicitud) {
      contextoDescargando = false;
      if ($('#contexto-aviso').textContent === 'Descargando vista previa…') $('#contexto-aviso').hidden = true;
      actualizarBotonesDrawer();
      // El aviso de descarga también bloquea el render dentro del try; ya
      // terminó la descarga, así que pintamos la vista definitiva ahora.
      mostrarPreviewDrawer(contextoDoc || actual);
    }
  }
}

function cerrarContexto({ restaurarFoco = true } = {}) {
  if ($('#contexto-panel').hidden) return;
  contextoDocId = null;
  contextoDoc = null;
  contextoDescargando = false;
  contextoSolicitud++;
  $('#contexto-panel').hidden = true;
  $('#contexto-scrim').hidden = true;
  $('#contexto-preview').textContent = '';
  sincronizarBloqueo();
  if (restaurarFoco && focoContexto?.isConnected && focoContexto.offsetParent !== null) focoContexto.focus();
}

// ---------------------------------------------------------------------------
// Visor ampliado dentro de la misma ventana (sin API Fullscreen)
// ---------------------------------------------------------------------------
function abrirPreviewAmpliado(doc) {
  if (!doc) return;
  if (doc.status !== 'downloaded') {
    setMensaje('Primero descarga el documento para verlo en grande.', true);
    return;
  }
  focoPreview = document.activeElement;
  previewDocId = doc.id;
  previewDoc = { ...doc };
  $('#preview-titulo').textContent = doc.filename || 'Vista previa';
  const cont = $('#preview-contenido');
  cont.textContent = '';
  cont.appendChild(construirPreviewArchivo(doc));
  $('#preview-panel').hidden = false;
  sincronizarBloqueo();
  actualizarBotonesVista();
  $('#preview-cerrar').focus({ preventScroll: true });
}

function cerrarPreview({ restaurarFoco = true } = {}) {
  if ($('#preview-panel').hidden) return;
  previewDocId = null;
  previewDoc = null;
  $('#preview-panel').hidden = true;
  $('#preview-contenido').textContent = '';
  sincronizarBloqueo();
  if (restaurarFoco && focoPreview?.isConnected && focoPreview.offsetParent !== null) focoPreview.focus();
}

// ---------------------------------------------------------------------------
// Modales de sistema, impresora y logs
// ---------------------------------------------------------------------------
function abrirModal(sel, retorno = null) {
  const el = $(sel);
  if (!el || !el.hidden) return;
  if (!focosModales.has(sel)) focosModales.set(sel, retorno || document.activeElement);
  el.hidden = false;
  sincronizarBloqueo();
  const primero = el.querySelector('button:not([hidden]):not(:disabled), select, input');
  if (primero) primero.focus({ preventScroll: true });
}

function cerrarModal(sel, { restaurar = true } = {}) {
  const el = $(sel);
  if (!el || el.hidden) return;
  const foco = focosModales.get(sel);
  el.hidden = true;
  focosModales.delete(sel);
  sincronizarBloqueo();
  if (restaurar && foco?.isConnected && foco.offsetParent !== null) foco.focus();
}

async function abrirLogs() {
  cerrarModal('#sistema-panel', { restaurar: false });
  abrirModal('#logs-panel', $('#btn-sistema'));
  $('#logs-titulo').textContent = 'Registro de diagnóstico';
  $('#logs-contenido').textContent = 'Cargando registro…';
  try {
    const r = await api('/api/debug-log');
    $('#logs-titulo').textContent = `Registro: ${r.file}`;
    $('#logs-contenido').textContent = (r.lines || []).join('\n') || '(sin líneas)';
  } catch (e) {
    $('#logs-contenido').textContent = 'No se pudo leer el log: ' + e.message;
  }
}

function limpiarArchivos() {
  const ok = window.confirm(
    '¿Eliminar TODOS los archivos descargados de la máquina?\n\n' +
    'La lista conserva el historial y los documentos vuelven a “Solo en WhatsApp” (solo se borran los archivos locales, de cualquier antigüedad).'
  );
  if (!ok) return;
  api('/api/limpiar', { method: 'POST' }).then(async (r) => {
    cerrarModal('#sistema-panel', { restaurar: false });
    setMensaje(`Limpieza: ${r.borrados} archivo(s) eliminado(s).`);
    await refresh();
  }).catch((e) => setMensaje('No se pudo limpiar: ' + e.message, true));
}

// ---------------------------------------------------------------------------
// Arranque e interacción
// ---------------------------------------------------------------------------
function instalarEventos() {
  $('#tipoGroup').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-tipo]');
    if (!btn) return;
    state.tipo = btn.dataset.tipo;
    state.pagina = 0;
    guardarFiltro(state.tipo);
    silenciarNovedad = true;
    actualizarEstadoControles();
    refresh();
  });

  $('#origenGroup').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-origen]');
    if (!btn) return;
    state.origen = btn.dataset.origen;
    state.pagina = 0;
    silenciarNovedad = true;
    actualizarEstadoControles();
    refresh();
  });

  $('#busqueda').addEventListener('input', (ev) => {
    clearTimeout(busquedaTimer);
    busquedaTimer = setTimeout(() => {
      state.q = ev.target.value;
      state.pagina = 0;
      silenciarNovedad = true;
      actualizarEstadoControles();
      refresh();
    }, 250);
  });

  $('#orden').addEventListener('change', (ev) => {
    state.orden = ev.target.value === 'asc' ? 'asc' : 'desc';
    state.pagina = 0;
    silenciarNovedad = true;
    refresh();
  });

  $('#btn-limpiar-filtros').addEventListener('click', limpiarFiltros);
  $('#vacio-limpiar').addEventListener('click', limpiarFiltros);

  $('#btn-prev').addEventListener('click', () => {
    if (state.pagina > 0) {
      state.pagina--;
      silenciarNovedad = true;
      refresh();
      $('#lista').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
  $('#btn-next').addEventListener('click', () => {
    const totalPaginas = Math.max(1, Math.ceil(state.docsTotal / PAGE));
    if (state.pagina < totalPaginas - 1) {
      state.pagina++;
      silenciarNovedad = true;
      refresh();
      $('#lista').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  $('#lista').addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-accion]');
    if (btn) {
      const doc = state.docs.find((d) => d.id === btn.dataset.id);
      if (!doc) return;
      if (btn.dataset.accion === 'imprimir') encolarDesdeFila(doc);
      else if (btn.dataset.accion === 'preview') void abrirContexto(doc.id);
      return;
    }
    const row = ev.target.closest('.doc-row');
    if (row) void abrirContexto(row.dataset.id);
  });

  // Panel lateral
  $('#contexto-cerrar').addEventListener('click', () => cerrarContexto());
  $('#contexto-scrim').addEventListener('click', () => cerrarContexto());
  const abrirGrandeDesdeDrawer = () => {
    const doc = contextoDoc;
    if (puedeAbrirEnGrande(doc)) abrirPreviewAmpliado(doc);
  };
  $('#preview-ampliar').addEventListener('click', abrirGrandeDesdeDrawer);
  $('#contexto-preview').addEventListener('click', (ev) => {
    if (!puedeAbrirEnGrande(contextoDoc)) return;
    ev.preventDefault();
    abrirGrandeDesdeDrawer();
  });
  $('#contexto-preview').addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    if (!puedeAbrirEnGrande(contextoDoc)) return;
    ev.preventDefault();
    abrirGrandeDesdeDrawer();
  });
  $('#contexto-imprimir').addEventListener('click', () => {
    if (contextoDoc) imprimirDesdeVista(contextoDoc);
  });
  $('#contexto-descargar').addEventListener('click', async () => {
    const doc = contextoDoc;
    if (!doc) return;
    $('#contexto-descargar').disabled = true;
    try {
      const r = await asegurarDescarga(doc);
      $('#contexto-aviso').hidden = true;
      $('#contexto-aviso').textContent = '';
      setMensaje(`Descargado: ${r.fileName}`);
      mostrarPreviewDrawer(contextoDoc || doc);
      actualizarBotonesDrawer();
    } catch (e) {
      $('#contexto-aviso').hidden = false;
      $('#contexto-aviso').textContent = 'No se pudo descargar: ' + e.message;
      actualizarBotonesDrawer();
    }
  });

  // Visor ampliado
  $('#preview-cerrar').addEventListener('click', () => cerrarPreview());
  $('#preview-panel').addEventListener('click', (ev) => { if (ev.target === $('#preview-panel')) cerrarPreview(); });
  $('#preview-imprimir').addEventListener('click', () => {
    const doc = previewDoc;
    if (doc) imprimirDesdeVista(doc);
  });

  // Cola
  $('#btn-cola').addEventListener('click', () => {
    const e = cola.estado();
    if (!e.total) { mostrarToast('La cola de impresión está vacía.'); return; }
    const pend = e.pendientes.length;
    mostrarToast(e.actual
      ? `Imprimiendo ${e.actual.filename}${pend ? ` · ${pend} en cola` : ''}.`
      : `Hay ${pend} documento${pend === 1 ? '' : 's'} en la cola.`);
  });
  $('#cola-vaciar').addEventListener('click', () => {
    const n = cola.vaciarPendientes();
    if (n) setMensaje(`Se quitaron ${n} documento${n === 1 ? '' : 's'} pendiente${n === 1 ? '' : 's'} de la cola. El trabajo en curso continúa.`);
  });

  // Sistema
  $('#btn-sistema').addEventListener('click', () => {
    consultarUpdate();
    abrirModal('#sistema-panel');
  });
  $('#sistema-panel').addEventListener('click', (ev) => {
    if (ev.target.classList.contains('scrim')) cerrarModal('#sistema-panel');
  });
  $('#sistema-panel').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-cerrar-sistema]');
    if (btn) cerrarModal('#sistema-panel');
  });
  $('#sistema-cerrar').addEventListener('click', () => cerrarModal('#sistema-panel'));
  $('#btn-qr').addEventListener('click', () => {
    cerrarModal('#sistema-panel', { restaurar: false });
    void solicitarQr();
  });
  $('#btn-notif').addEventListener('click', async () => {
    try {
      const p = await Notification.requestPermission();
      $('#fila-notificaciones').hidden = p !== 'default';
      if (p === 'granted') setMensaje('Notificaciones activadas. Avisaremos sin molestar.');
      else if (p === 'denied') mostrarToast('No se concedió permiso para las notificaciones.');
    } catch { /* el navegador puede bloquear la petición */ }
  });
  $('#btn-update').addEventListener('click', actualizarApp);
  $('#btn-logs').addEventListener('click', () => void abrirLogs());
  $('#logs-cerrar').addEventListener('click', () => cerrarModal('#logs-panel'));
  $('#logs-panel').addEventListener('click', (ev) => { if (ev.target.classList.contains('scrim')) cerrarModal('#logs-panel'); });
  $('#btn-limpiar').addEventListener('click', limpiarArchivos);

  // Impresora
  $('#btn-abrir-impresora').addEventListener('click', async () => {
    await cargarImpresoras(impresoraGuardada);
    abrirModal('#impresora-panel', $('#btn-abrir-impresora'));
    $('#impresora').focus({ preventScroll: true });
  });
  $('#impresora-cerrar').addEventListener('click', () => cerrarModal('#impresora-panel'));
  $('#impresora-panel').addEventListener('click', (ev) => { if (ev.target.classList.contains('scrim')) cerrarModal('#impresora-panel'); });
  $('#btn-guardar-impresora').addEventListener('click', async () => {
    const valor = $('#impresora').value.trim();
    try {
      await api('/api/printer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printer: valor }),
      });
      impresoraGuardada = valor;
      actualizarEtiquetaImpresora();
      cerrarModal('#impresora-panel');
      setMensaje('Impresora configurada.');
    } catch (e) {
      $('#impresoras-aviso').textContent = 'No se pudo guardar: ' + e.message;
    }
  });

  // Teclado: Escape cierra la capa superior.
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (!$('#logs-panel').hidden) { cerrarModal('#logs-panel'); return; }
    if (!$('#impresora-panel').hidden) { cerrarModal('#impresora-panel'); return; }
    if (!$('#sistema-panel').hidden) { cerrarModal('#sistema-panel'); return; }
    if (!$('#preview-panel').hidden) { cerrarPreview(); return; }
    if (!$('#contexto-panel').hidden) cerrarContexto();
  });

  // Refresco al volver a la pestaña.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}

async function principal() {
  $('#formato-reloj').textContent = `Hora local (${zona}) · formato del dispositivo: ${ETIQUETA_RELOJ}`;
  $('#resumen').textContent = 'Cargando documentos…';
  $('.paginador').hidden = true;
  actualizarEstadoControles();
  pintarCola(cola.estado());

  try {
    const r = await api('/api/printer');
    impresoraGuardada = r.printer || '';
  } catch { /* el servidor puede no estar listo aún */ }
  await cargarImpresoras(impresoraGuardada);

  if ('Notification' in window && Notification.permission === 'default') {
    $('#fila-notificaciones').hidden = false;
  }

  instalarEventos();
  consultarUpdate();
  setInterval(consultarUpdate, 5 * 60 * 1000);
  await refresh();
  setInterval(() => refresh({ auto: true }), 5000);
}

principal();
