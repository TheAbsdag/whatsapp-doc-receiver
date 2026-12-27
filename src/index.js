// Arranque: servidor HTTP plano (sin frameworks) + conexión Baileys en el
// MISMO proceso Node. Escucha SOLO en 127.0.0.1 (loopback).
//
// API:
//   GET  /api/status            → { connected, loggedIn, requiresQr, lastMessageAt }
//   GET  /api/qr                → { qrBase64 } (PNG) | 404
//   GET  /api/documents         → { documents, total, offset, limit } (paginado)
//                                  filtros: tipo, origen, q; incluye counts para los botones
//   POST /api/documents/:id/download → { ok, fileName, path } | 404/500
//   GET  /api/documents/:id/file    → sirve el archivo descargado (vista previa) | 404/409/403
//   POST /api/documents/:id/print    → { ok, message } | 404/409/500
//   GET  /api/chat/:jid/messages → { chat, messages: [...] } contexto del chat
//   GET  /api/documents/:id/contexto → ventana del documento (4 antes + hasta 4 después)
//   GET  /api/debug-log          → { file, lines } últimas líneas del log de diagnóstico
//   GET/POST /api/printer       → leer/guardar el nombre de impresora
//   GET  /api/printers          → { printers: [...] } del sistema (lpstat -a)
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import QRCode from 'qrcode'
import * as baileys from './baileys.js'
import * as updateMod from './update.js'
import * as store from './store.js'
import { registroDescargable } from './mensajes.js'
import { readJson, writeJsonAtomic, saveDownload, sanitizeFilename } from './files.js'
import { printDocument, listPrinters } from './printer.js'
import { dbg, debugInit, leerUltimas, DEBUG_FILE } from './diag.js'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const WEB_DIR = path.join(ROOT, 'src', 'web')
const CONFIG_FILE = path.join(ROOT, 'config.json')
const STATE_FILE = path.join(store.DATA_DIR, 'state.json')

// Versión de la app (package.json): se expone en /api/status y en la web para
// saber de un vistazo si el proceso que corre es el actual (si el botón Logs
// da "No encontrado", el servicio sigue con el código viejo).
const VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '0'
  } catch {
    return '0'
  }
})()

const DEFAULT_CONFIG = {
  port: 8787,
  host: '127.0.0.1',
  downloadsDir: '~/WhatsAppDocs',
  printer: '',
}

const STATIC_FILES = {
  '/': 'index.html',
  '/app.js': 'app.js',
  '/queue.js': 'queue.js',
  '/style.css': 'style.css',
}

const MIME = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
}

const EXT_POR_MIME = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'text/plain': 'txt',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/zip': 'zip',
}

// Tipos de contenido para servir archivos (vista previa en el navegador).
const ARCHIVO_MIME = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
}

// ---------------------------------------------------------------------------
// Configuración (config.json opcional; valores por defecto en este archivo)
// ---------------------------------------------------------------------------

function expandHome(p) {
  const s = String(p || '')
  if (s === '~' || s.startsWith('~/') || s.startsWith('~\\')) {
    return path.join(os.homedir(), s.slice(2))
  }
  return s
}

export function loadConfig() {
  const cfg = { ...DEFAULT_CONFIG, ...readJson(CONFIG_FILE, {}) }
  cfg.downloadsDir = expandHome(cfg.downloadsDir)
  return cfg
}

/** Persiste en config.json las claves que el usuario puede editar. */
export function saveConfig(cfg, patch) {
  Object.assign(cfg, patch)
  const raw = readJson(CONFIG_FILE, {})
  writeJsonAtomic(CONFIG_FILE, {
    port: cfg.port,
    host: cfg.host,
    downloadsDir: raw.downloadsDir ?? cfg.downloadsDir,
    printer: cfg.printer,
    ...(raw.lpBin ? { lpBin: raw.lpBin } : {}),
    ...(Array.isArray(raw.lpArgsPrefix) ? { lpArgsPrefix: raw.lpArgsPrefix } : {}),
  })
}

// ---------------------------------------------------------------------------
// Estado liviano (último mensaje recibido) en data/state.json
// ---------------------------------------------------------------------------

let lastMessageAt = readJson(STATE_FILE, {}).lastMessageAt || null

function saveState() {
  writeJsonAtomic(STATE_FILE, { lastMessageAt })
}

// ---------------------------------------------------------------------------
// Utilidades de mensajes
// ---------------------------------------------------------------------------

function marcaTiempo() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function extParaMime(mime) {
  if (EXT_POR_MIME[mime]) return EXT_POR_MIME[mime]
  const sub = String(mime || '').split('/')[1] || ''
  const limpio = sanitizeFilename(sub)
  return limpio && limpio.length <= 8 && limpio !== 'octet-stream' ? limpio : 'bin'
}

/** Nombre visible del registro: saneado, con extensión garantizada. */
function makeFilename(info) {
  let name = sanitizeFilename(info.filename || '')
  if (!name) name = `${info.kind}_${marcaTiempo()}`
  if (!path.extname(name)) name = `${name}.${extParaMime(info.mime)}`
  return name
}

// ---------------------------------------------------------------------------
// Servidor HTTP
// ---------------------------------------------------------------------------

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(obj))
}

function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    let datos = ''
    req.on('data', (c) => {
      datos += c
      if (datos.length > 64 * 1024) {
        req.destroy()
        reject(new Error('Cuerpo demasiado grande'))
      }
    })
    req.on('end', () => {
      try {
        resolve(datos ? JSON.parse(datos) : {})
      } catch {
        reject(new Error('JSON inválido'))
      }
    })
    req.on('error', reject)
  })
}

/** Nombre legible de un jid ('' si no es necesario). */
function nombreLegible(jid) {
  if (!jid) return ''
  return jid.includes('@') ? store.contactosGet(jid) || jid : jid
}

/** ¿El documento coincide con el filtro de tipo? (todos | pdf | imagen | otros) */
function coincideTipo(d, tipo) {
  const mime = String(d.mime || '')
  const ext = String(d.filename || '').toLowerCase().split('.').pop()
  const esPdf = mime === 'application/pdf' || ext === 'pdf'
  const esImagen = mime.startsWith('image/')
  if (tipo === 'pdf') return esPdf
  if (tipo === 'imagen') return esImagen
  if (tipo === 'otros') return !esPdf && !esImagen
  return true
}

/** ¿El documento coincide con el filtro de origen? (ambos | recibido | enviado) */
function coincideOrigen(d, origen) {
  if (origen === 'recibido') return d.direction !== 'sent'
  if (origen === 'enviado') return d.direction === 'sent'
  return true
}

/** Vista pública de un registro (sin el mensaje crudo de WhatsApp). */
function publico(d) {
  // Remitente legible: si quedó guardado como jid (historial/catch-up, a veces
  // formato @lid sin pushName), se resuelve con el nombre del contacto.
  const crudo = d.from || d.remoteJid || ''
  const from = crudo.includes('@')
    ? store.contactosGet(crudo) || store.contactosGet(d.remoteJid) || crudo
    : crudo
  return {
    id: d.id,
    remoteJid: d.remoteJid,
    from,
    direction: d.direction || 'received', // 'sent' = enviado desde el teléfono vinculado
    filename: d.filename,
    mime: d.mime,
    size: d.size,
    caption: d.caption,
    receivedAt: d.receivedAt,
    status: d.status,
  }
}

/**
 * Elimina de disco los archivos de documentos descargados con antigüedad
 * >= limiteMs (0 = todos). Sólo toca rutas DENTRO de downloadsDir. Los
 * registros pasan a 'pending' (la lista conserva el historial). Devuelve
 * { borrados, bytes }.
 */
export function limpiarDescargados(config, limiteMs = 0) {
  const base = path.resolve(config.downloadsDir)
  let borrados = 0
  let bytes = 0
  for (const d of store.listaDescargados(limiteMs)) {
    const ruta = path.resolve(d.path)
    if (ruta !== base && !ruta.startsWith(base + path.sep)) {
      dbg('Limpieza: se omite ruta fuera de downloadsDir:', ruta)
      continue
    }
    try {
      bytes += fs.statSync(ruta).size
      fs.rmSync(ruta, { force: true })
      borrados++
    } catch {
      // archivo ya no existía: igual se deja el registro en pendiente
    }
    store.update(d.id, { status: 'pending', path: null })
    dbg('Limpieza: eliminado', { id: d.id, filename: d.filename, ruta })
  }
  return { borrados, bytes }
}

/** Limpieza automática y silenciosa: solo archivos de más de 3 días. */
function limpiarAutomatico(config) {
  try {
    const r = limpiarDescargados(config, 3 * 24 * 60 * 60 * 1000)
    if (r.borrados) dbg('Limpieza automática (>3 días):', r)
  } catch (e) {
    dbg('ERROR limpieza automática:', e?.stack || String(e))
  }
}

/**
 * Ventana de contexto de un documento: 4 mensajes antes + hasta 4 después.
 * Los registros nuevos guardan su propia ventana (contexto{antes,despues},
 * que se llena a medida que llegan mensajes). Los viejos (sin contexto) se
 * reconstruyen con mejor esfuerzo desde el chatlog acotado.
 */
function ventanaContexto(doc) {
  if (doc.contexto && Array.isArray(doc.contexto.antes) && Array.isArray(doc.contexto.despues)) {
    return { antes: doc.contexto.antes, despues: doc.contexto.despues }
  }
  const todos = store.chatVentana(doc.remoteJid, 10)
  const i = todos.findIndex((m) => m.id === doc.id)
  if (i < 0) return { antes: [], despues: [] }
  return {
    antes: todos.slice(Math.max(0, i - 4), i),
    despues: todos.slice(i + 1, i + 5),
  }
}

/**
 * Crea la app HTTP. `api` (inyectable para tests) debe exponer:
 *   getStatus(), getQrString(), downloadMedia(message)
 */
export function createApp({ config, api, updater } = {}) {
  const cfg = config || loadConfig()
  const iface = api || baileys
  const upd = updater || updateMod
  let actualizando = false // candado: una sola actualización a la vez

  return http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://localhost')
      const p = u.pathname

      // --- estáticos (whitelist: solo los tres archivos del proyecto)
      if (req.method === 'GET' && Object.hasOwn(STATIC_FILES, p)) {
        const archivo = path.join(WEB_DIR, STATIC_FILES[p])
        const cuerpo = await fs.promises.readFile(archivo)
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(archivo).slice(1)] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        })
        return res.end(cuerpo)
      }

      // --- API
      if (req.method === 'GET' && p === '/api/status') {
        return json(res, 200, { ...iface.getStatus(), lastMessageAt, version: VERSION })
      }

      // --- Actualización desde la propia web (sin git; ver src/update.js)
      if (req.method === 'GET' && p === '/api/update/status') {
        return json(res, 200, await upd.estado())
      }

      if (req.method === 'POST' && p === '/api/update') {
        if (actualizando) return json(res, 409, { error: 'Ya hay una actualización en curso' })
        actualizando = true
        try {
          const r = await upd.aplicar()
          const restarting = !!upd.bajoServicio()
          json(res, 200, { ok: true, commit: r.commit, deps: !!r.deps, restarting })
          if (restarting) {
            // El supervisor (systemd / Tarea programada) vuelve a arrancar el
            // proceso cuando éste sale con código 1. El retraso deja salir la
            // respuesta HTTP y que el navegador la reciba completa.
            setTimeout(() => upd.salirParaReiniciar({ delayMs: 800 }), 150)
          }
          return
        } catch (e) {
          dbg('ERROR actualización:', e?.stack || String(e))
          return json(res, 500, { error: e?.message || String(e) })
        } finally {
          actualizando = false
        }
      }

      if (req.method === 'GET' && p === '/api/qr') {
        const qr = iface.getQrString()
        if (!qr) return json(res, 404, { error: 'No hay QR pendiente' })
        const dataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 1 })
        return json(res, 200, { qrBase64: dataUrl.replace(/^data:image\/png;base64,/, '') })
      }

      if (req.method === 'GET' && p === '/api/documents') {
        const q = u.searchParams
        const limit = Math.min(200, Math.max(1, parseInt(q.get('limit') || '25', 10) || 25))
        const offset = Math.max(0, parseInt(q.get('offset') || '0', 10) || 0)
        const tipo = ['todos', 'pdf', 'imagen', 'otros'].includes(q.get('tipo')) ? q.get('tipo') : 'todos'
        const origen = ['ambos', 'recibido', 'enviado'].includes(q.get('origen')) ? q.get('origen') : 'ambos'
        const busqueda = String(q.get('q') || '').trim().slice(0, 200)
        const termino = busqueda.toLocaleLowerCase('es')
        // Los stubs de view-once ya abiertos (o media vencida sin URL/clave)
        // no se pueden mostrar ni imprimir: no entran a la bandeja.
        const historial = store.list().filter(registroDescargable)
        // La búsqueda usa el remitente ya resuelto (igual que la tabla), no el JID crudo.
        const conBusqueda = termino
          ? historial.filter((d) => {
              const remitente = publico(d).from || ''
              return `${d.filename || ''} ${d.caption || ''} ${remitente}`.toLocaleLowerCase('es').includes(termino)
            })
          : historial
        const porOrigen = conBusqueda.filter((d) => coincideOrigen(d, origen))
        const porTipo = conBusqueda.filter((d) => coincideTipo(d, tipo))
        const counts = {
          tipo: {
            todos: porOrigen.length,
            pdf: porOrigen.filter((d) => coincideTipo(d, 'pdf')).length,
            imagen: porOrigen.filter((d) => coincideTipo(d, 'imagen')).length,
            otros: porOrigen.filter((d) => coincideTipo(d, 'otros')).length,
          },
          origen: {
            recibido: porTipo.filter((d) => coincideOrigen(d, 'recibido')).length,
            ambos: porTipo.length,
            enviado: porTipo.filter((d) => coincideOrigen(d, 'enviado')).length,
          },
        }
        const filtrados = conBusqueda.filter((d) => coincideTipo(d, tipo) && coincideOrigen(d, origen))
        const base = q.get('order') === 'asc' ? [...filtrados].reverse() : filtrados
        return json(res, 200, {
          documents: base.slice(offset, offset + limit).map(publico),
          total: filtrados.length,
          offset,
          limit,
          filters: { tipo, origen, q: busqueda },
          counts,
        })
      }

      const mc = p.match(/^\/api\/chat\/([^/]+)\/messages$/)
      if (req.method === 'GET' && mc) {
        const jid = decodeURIComponent(mc[1])
        const limit = Math.min(50, Math.max(1, parseInt(u.searchParams.get('limit') || '10', 10) || 10))
        // Nombre legible del remitente (el participante en grupos; en 1:1 el
        // alias del contacto), para que las burbujas no muestren jids.
        const mensajes = store.chatMessages(jid, limit).map((m) => ({
          ...m,
          from: m.fromMe ? '' : nombreLegible(m.participant || m.remoteJid),
        }))
        return json(res, 200, { chat: jid, messages: mensajes })
      }

      if (req.method === 'GET' && p === '/api/debug-log') {
        return json(res, 200, { file: DEBUG_FILE, lines: leerUltimas(120) })
      }

      // Ventana de contexto de UN documento: hasta 4 mensajes antes y hasta 4
      // después (guardada por documento; los registros viejos se reconstruyen
      // con mejor esfuerzo desde el chatlog acotado).
      const cx = p.match(/^\/api\/documents\/([^/]+)\/contexto$/)
      if (req.method === 'GET' && cx) {
        const id = decodeURIComponent(cx[1])
        const doc = store.get(id)
        if (!doc) return json(res, 404, { error: 'Documento no encontrado' })
        const { antes, despues } = ventanaContexto(doc)
        const nombrar = (m) => ({
          ...m,
          from: m.fromMe ? '' : nombreLegible(m.participant || m.remoteJid),
        })
        const orden = (a, b) => String(a.ts || '').localeCompare(String(b.ts || ''))
        return json(res, 200, {
          id,
          remoteJid: doc.remoteJid,
          filename: doc.filename,
          direction: doc.direction,
          receivedAt: doc.receivedAt,
          from: doc.direction === 'sent' ? '' : nombreLegible(doc.remoteJid),
          before: antes.map(nombrar).sort(orden),
          after: despues.map(nombrar).sort(orden),
        })
      }

      // Limpieza manual: elimina TODOS los archivos descargados (sin importar
      // antigüedad); los registros quedan como "Pendiente".
      if (req.method === 'POST' && p === '/api/limpiar') {
        const r = limpiarDescargados(cfg, 0)
        return json(res, 200, { ok: true, ...r })
      }

      if (req.method === 'GET' && p === '/api/printer') {
        return json(res, 200, { printer: cfg.printer || '' })
      }

      if (req.method === 'GET' && p === '/api/printers') {
        const r = await listPrinters(cfg)
        return json(res, 200, r)
      }

      if (req.method === 'POST' && p === '/api/printer') {
        const cuerpo = await leerCuerpo(req)
        cfg.printer = String(cuerpo.printer ?? '').trim()
        if (cfg.persistConfig !== false) saveConfig(cfg, {})
        return json(res, 200, { ok: true, printer: cfg.printer })
      }

      const m = p.match(/^\/api\/documents\/([^/]+)\/(download|print|file)$/)
      if (req.method === 'POST' && m && m[2] !== 'file') {
        const id = decodeURIComponent(m[1])
        const doc = store.get(id)
        if (!doc) return json(res, 404, { error: 'Documento no encontrado' })

        if (m[2] === 'download') {
          try {
            const buffer = await iface.downloadMedia(doc.message)
            const salida = saveDownload(buffer, cfg.downloadsDir, doc.filename)
            store.update(id, { status: 'downloaded', path: salida, downloadedAt: new Date().toISOString() })
            dbg(`API descarga OK: ${doc.filename} → ${salida}`)
            return json(res, 200, { ok: true, fileName: path.basename(salida), path: salida })
          } catch (e) {
            dbg(`ERROR API descarga ${id} (${doc.filename}):`, e?.stack || String(e))
            return json(res, 500, { error: `No se pudo descargar: ${e.message}` })
          }
        }

        // --- print
        if (doc.status !== 'downloaded' || !doc.path) {
          dbg(`API print rechazado ${id}: aún no descargado`)
          return json(res, 409, { error: 'El documento aún no está descargado' })
        }
        const resultado = await printDocument(doc.path, cfg)
        if (!resultado.ok) dbg(`ERROR API print ${id} (${doc.filename}):`, resultado.message)
        return json(res, resultado.ok ? 200 : 500, resultado)
      }

      // --- vista previa: sirve el archivo descargado (solo desde downloadsDir)
      if (req.method === 'GET' && m && m[2] === 'file') {
        const id = decodeURIComponent(m[1])
        const doc = store.get(id)
        if (!doc) return json(res, 404, { error: 'Documento no encontrado' })
        if (doc.status !== 'downloaded' || !doc.path) {
          return json(res, 409, { error: 'El documento aún no está descargado' })
        }
        const base = path.resolve(cfg.downloadsDir)
        const ruta = path.resolve(doc.path)
        if (ruta !== base && !ruta.startsWith(base + path.sep)) {
          return json(res, 403, { error: 'El archivo está fuera de la carpeta de descargas' })
        }
        try {
          const stat = await fs.promises.stat(ruta)
          const tipo = ARCHIVO_MIME[path.extname(ruta).toLowerCase()] || 'application/octet-stream'
          res.writeHead(200, {
            'Content-Type': tipo,
            'Content-Length': stat.size,
            'Content-Disposition': 'inline',
            'Cache-Control': 'no-store',
          })
          fs.createReadStream(ruta).pipe(res)
          return
        } catch (e) {
          return json(res, 404, { error: `El archivo ya no existe: ${e.message}` })
        }
      }

      if (p === '/favicon.ico') {
        res.writeHead(204)
        return res.end()
      }

      return json(res, 404, { error: 'No encontrado' })
    } catch (e) {
      return json(res, 400, { error: e.message })
    }
  })
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------

function main() {
  debugInit(`whatsapp-doc-receiver v${VERSION} (proceso ${process.pid})`)
  const config = loadConfig()
  // Recuperar el historial persistido: documentos y contexto de chats
  // (si no se carga aquí, tras un reinicio la lista aparece vacía).
  store.load()
  store.chatLoad()
  store.contactosLoad()
  dbg('Arranque:', {
    host: config.host,
    port: config.port,
    downloadsDir: config.downloadsDir,
    printer: config.printer || '(por defecto)',
    documentosEnDisco: store.list().length,
    mensajesDeContextoEnDisco: store.chatCount(),
  })

  // Errores no capturados: que queden en el log de diagnóstico (la UI muestra
  // el botón "Logs") y no se pierdan en la nada.
  process.on('uncaughtException', (e) => dbg('ERROR GLOBAL uncaughtException:', e?.stack || String(e)))
  process.on('unhandledRejection', (e) => dbg('ERROR GLOBAL unhandledRejection:', e?.stack || String(e)))

  const app = createApp({ config })
  app.listen(config.port, config.host, () => {
    console.log(`whatsapp-doc-receiver escuchando en http://${config.host}:${config.port}`)
    console.log(`Descargas en: ${config.downloadsDir}`)
  })

  // Limpieza automática y silenciosa: archivos descargados de más de 3 días.
  // Corre al arrancar y cada 10 minutos (no interfiere con la UI).
  limpiarAutomatico(config)
  setInterval(() => limpiarAutomatico(config), 10 * 60 * 1000)

  baileys.start({
    onMessage: () => {
      lastMessageAt = new Date().toISOString()
      saveState()
    },
    onChatMessage: (_msg, info, opciones = {}) => {
      const persist = opciones.batch !== true
      const m = {
        id: _msg.key.id,
        remoteJid: info.remoteJid,
        participant: info.participant || '',
        fromMe: info.fromMe,
        ts: info.ts,
        kind: info.kind,
        text: info.text,
        filename: info.filename,
        mime: info.mime,
      }
      store.chatAdd(m, { persist })
      // Ventana "después": este mensaje se suma (hasta 4) a los documentos
      // del mismo chat que ya tienen contexto guardado.
      store.contextoDespuesAgregar(info.remoteJid, m, { persist })
    },
    onDocument: (msg, info, opciones = {}) => {
      const persist = opciones.batch !== true
      if (store.get(msg.key.id)) return // ya registrado (historial/catch-up repetido)
      const ts = msg.messageTimestamp ? Number(msg.messageTimestamp) * 1000 : Date.now()
      const record = {
        id: msg.key.id,
        remoteJid: msg.key.remoteJid || '',
        from: info.from,
        direction: msg.key.fromMe ? 'sent' : 'received',
        filename: makeFilename(info),
        mime: info.mime,
        size: info.size,
        caption: info.caption,
        receivedAt: new Date(ts).toISOString(), // fecha del mensaje (no de llegada al registro)
        status: 'pending',
        path: null,
        message: msg, // necesario para re-descargar la media más tarde
      }
      store.add(record, { persist })
      // Ventana "antes": snapshot de los 4 mensajes que preceden al archivo
      // (el propio mensaje ya está en el chatlog y lo excluye contextoInicial).
      // Siempre se guarda (aunque vacía) para que los posteriores se sumen.
      store.update(record.id, {
        contexto: { antes: store.contextoInicial(record.remoteJid, record.id), despues: [] },
      }, { persist })
    },
    // Los lotes de historial no escriben disco por cada mensaje: se acumulan
    // en memoria y se persisten una vez por tanda, dejando respirar al HTTP.
    onHistoryProgress: () => { store.flush() },
    onHistoryEnd: () => { store.flush() },
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main()
}
