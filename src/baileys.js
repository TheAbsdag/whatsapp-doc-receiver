// Conexión a WhatsApp Web vía Baileys (protocolo no oficial).
// - Sesión persistente en data/auth (no vuelve a pedir QR salvo desvinculación).
// - Reconexión automática ante 'close' con backoff; QR fresco si la sesión se
//   desvincula (DisconnectReason.loggedOut → se limpia data/auth).
// - Mensajes: se procesan 'notify' (tiempo real) Y 'append' (catch-up de lo
//   recibido con el equipo apagado al reconectar) + 'messaging-history.set'
//   (historial que el teléfono envía al vincular). Todo se deduplica por id.
// - El keep-alive / autoping de la conexión lo maneja Baileys internamente
//   (ping periódico del WebSocket), no hay que hacer nada extra.
// - Logs tranquilos: pino en nivel 'warn'.
import fs from 'node:fs'
import path from 'node:path'
import pino from 'pino'
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  downloadMediaMessage,
  normalizeMessageContent,
  encryptMediaRetryRequest,
  decryptMediaRetryData,
  getUrlFromDirectPath,
  proto,
} from '@whiskeysockets/baileys'
import { dbg } from './diag.js'
import { contactosSet } from './store.js'
import {
  extraerDocumento, extraerChat, esContexto,
  requiereReenvioMedia, mensajeErrorDescarga,
} from './mensajes.js'

const DATA_DIR = path.resolve(process.env.WHATSAPP_DOC_RECEIVER_DATA_DIR || 'data')
const BAIL_LOGFILE = path.join(DATA_DIR, 'baileys.log')
fs.mkdirSync(DATA_DIR, { recursive: true })
// Pino interno de Baileys a ARCHIVO (JSON): los warnings/errores del protocolo
// (p. ej. fallo al descargar el blob de historial) quedan visibles.
const logger = pino(
  { level: process.env.WHATSAPP_DOC_RECEIVER_LOG_LEVEL || 'warn' },
  pino.destination(BAIL_LOGFILE),
)

const AUTH_DIR = path.resolve(process.env.WHATSAPP_DOC_RECEIVER_AUTH_DIR || 'data/auth')

const estado = {
  connected: false, // conexión WebSocket abierta
  loggedIn: false, // sesión enlazada (credenciales válidas)
  requiresQr: true, // hay que vincular/re-vincular desde el teléfono
  qrString: null, // último QR pendiente (cadena que escanea el teléfono)
}

let sock = null
let intento = 0
let timerReconexion = null
let cadenaHistorial = Promise.resolve()
const TAMANO_TANDA_HISTORIAL = 200

export function getStatus() {
  return {
    connected: estado.connected,
    loggedIn: estado.loggedIn,
    requiresQr: estado.requiresQr,
  }
}

export function getQrString() {
  return estado.qrString
}

const ESPERA_REENVIO_MS = 8000

/**
 * Pide al teléfono que re-suba la media vencida y actualiza en memoria
 * `media.url`/`media.directPath` del mensaje. La espera está acotada para que
 * la petición HTTP no quede colgada si el teléfono no responde.
 */
async function refrescarMediaVencida(message, timeoutMs = ESPERA_REENVIO_MS) {
  if (!sock) throw new Error('Sin conexión con WhatsApp')
  if (typeof sock.sendNode !== 'function' || !sock.ev) throw new Error('El socket no permite pedir reenvío')
  const contenido = normalizeMessageContent(message?.message) || {}
  const media = contenido.documentMessage || contenido.imageMessage
  if (!media?.mediaKey) throw new Error('La media no tiene mediaKey')
  const meId = sock.user?.id || sock.authState?.creds?.me?.id
  if (!meId) throw new Error('Sin identidad de sesión para pedir reenvío')
  const mediaKey = Buffer.isBuffer(media.mediaKey) ? media.mediaKey : Buffer.from(media.mediaKey)
  const nodo = await encryptMediaRetryRequest(message.key, mediaKey, meId)

  let limpiar = () => {}
  const respuesta = new Promise((resolve, reject) => {
    const alActualizar = async (updates) => {
      const actualizacion = (updates || []).find((u) => u?.key?.id === message.key.id)
      if (!actualizacion) return
      limpiar()
      if (actualizacion.error) { reject(actualizacion.error); return }
      try {
        const datos = await decryptMediaRetryData(actualizacion.media, mediaKey, message.key.id)
        if (datos.result !== proto.MediaRetryNotification.ResultType.SUCCESS) {
          reject(new Error('WhatsApp no pudo reenviar el archivo'))
          return
        }
        media.directPath = datos.directPath
        media.url = getUrlFromDirectPath(datos.directPath)
        resolve()
      } catch (e) { reject(e) }
    }
    const alCerrar = ({ connection, lastDisconnect }) => {
      if (connection !== 'close') return
      limpiar()
      reject(lastDisconnect?.error || new Error('Conexión cerrada durante el reenvío'))
    }
    const timer = setTimeout(() => {
      limpiar()
      reject(new Error('WhatsApp no respondió a la solicitud de reenvío'))
    }, timeoutMs)
    limpiar = () => {
      clearTimeout(timer)
      sock.ev.off('messages.media-update', alActualizar)
      sock.ev.off('connection.update', alCerrar)
    }
    sock.ev.on('messages.media-update', alActualizar)
    sock.ev.on('connection.update', alCerrar)
  })

  await Promise.all([sock.sendNode(nodo), respuesta])
}

/**
 * Descarga la media de un mensaje (documento o imagen) y devuelve el buffer.
 * Si la URL caducó (403/404/410), pide un reenvío acotado y reintenta una vez.
 */
export async function downloadMedia(message) {
  if (!sock) throw new Error('Sin conexión con WhatsApp')
  const bajar = () => downloadMediaMessage(message, 'buffer', {}, { logger })
  try {
    return await bajar()
  } catch (error) {
    if (!requiereReenvioMedia(error)) throw new Error(mensajeErrorDescarga(error))
    try {
      await refrescarMediaVencida(message)
    } catch (e) {
      dbg('BAILEYS reenvío de media no disponible:', e?.message || String(e))
      throw new Error(mensajeErrorDescarga(error))
    }
    try {
      return await bajar()
    } catch (e2) {
      dbg('BAILEYS descarga tras reenvío falló:', e2?.message || String(e2))
      throw new Error(mensajeErrorDescarga(e2))
    }
  }
}

/**
 * Versión de WhatsApp Web que se anuncia en el handshake.
 *
 * Baileys trae una versión fija que envejece; cuando WhatsApp retira esa
 * revisión, rechaza la conexión con 405 "Connection Failure" antes de mostrar
 * QR o iniciar sesión (la sesión guardada sigue válida: `desvinculado: false`).
 * Por eso se resuelve EN VIVO desde sw.js de WhatsApp Web (la misma que anuncia
 * un navegador real) y solo si eso falla se cae a la versión de Baileys.
 *
 * Devuelve undefined para que Baileys use su valor por defecto.
 */
export async function versionWaWeb() {
  const viva = await fetchLatestWaWebVersion({})
  if (viva.isLatest && Array.isArray(viva.version)) {
    dbg('BAILEYS versión WA Web en vivo:', viva.version.join('.'))
    return viva.version
  }
  dbg('BAILEYS advertencia: no se pudo leer la versión viva de WhatsApp Web:', viva?.error?.message || 'respuesta inesperada')
  const deBaileys = await fetchLatestBaileysVersion()
  if (Array.isArray(deBaileys.version)) {
    dbg('BAILEYS versión Baileys (respaldo):', deBaileys.version.join('.'))
    return deBaileys.version
  }
  dbg('BAILEYS advertencia: sin versión disponible; se usará la de Baileys por defecto')
  return undefined
}

async function conectar(handlers) {
  fs.mkdirSync(AUTH_DIR, { recursive: true })
  dbg('BAILEYS conectar(): sesión en', AUTH_DIR)
  const { state: auth, saveCreds } = await useMultiFileAuthState(AUTH_DIR)

  const version = await versionWaWeb()

  sock = makeWASocket({
    version: Array.isArray(version) ? version : undefined,
    auth,
    logger,
    generateHighQualityLinkPreview: false, // ahorra procesamiento/RAM
    // B: acepta la sincronización de historial que el teléfono ofrezca al
    // vincular (por defecto Baileys la descarta con syncFullHistory:false).
    // NO se pide historial completo (requireFullSync sigue en false): solo se
    // registra lo que WhatsApp decida compartir (INITIAL_BOOTSTRAP/RECENT).
    shouldSyncHistoryMessage: () => true,
  })

  sock.ev.on('creds.update', saveCreds)

  // Nombres visibles de contactos (para mostrar remitente legible incluso en
  // mensajes @lid del historial/catch-up, que no traen pushName).
  const guardarContacto = (c) => {
    if (!c || !c.id) return
    const nombre = c.name || c.notify || c.verifiedName || ''
    if (!nombre) return
    contactosSet(c.id, nombre)
    if (c.lid) contactosSet(c.lid, nombre)
    if (c.jid) contactosSet(c.jid, nombre)
  }
  sock.ev.on('contacts.update', (lista) => { for (const c of lista) guardarContacto(c) })
  sock.ev.on('contacts.upsert', (lista) => { for (const c of lista) guardarContacto(c) })

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update
    const estadoMsg = connection
      ? `conexión=${connection}`
      : qr ? 'qr=nuevo' : `actualización=${Object.keys(update).join(',')}`
    dbg('BAILEYS connection.update:', estadoMsg)

    if (qr) {
      estado.qrString = qr
      estado.requiresQr = true
    }

    if (connection === 'open') {
      intento = 0
      estado.connected = true
      estado.loggedIn = true
      estado.requiresQr = false
      estado.qrString = null
      dbg('BAILEYS conectado a WhatsApp')
      logger.info('WhatsApp conectado')
    } else if (connection === 'close') {
      estado.connected = false
      const code = lastDisconnect?.error?.output?.statusCode
      const desvinculado = code === DisconnectReason.loggedOut
      dbg('BAILEYS conexión cerrada:', {
        estado: lastDisconnect?.error?.message || 'sin detalle',
        code,
        desvinculado,
        // {reason, location} que manda WhatsApp (p. ej. 405 "client too old")
        servidor: lastDisconnect?.error?.data || undefined,
      })

      if (desvinculado) {
        logger.warn('Sesión desvinculada desde el teléfono: se requiere un QR nuevo')
        estado.loggedIn = false
        estado.requiresQr = true
        estado.qrString = null
        try {
          fs.rmSync(AUTH_DIR, { recursive: true, force: true })
        } catch {
          // sin permisos u otro problema: el QR nuevo se puede pedir igual
        }
        intento = 0
      }
      reconectar(handlers)
    }
  })

  // Procesa UN mensaje: documentos al registro y contexto del chat al log
  // acotado. Los dos stores se deduplican por id, así que es seguro que un
  // mismo mensaje llegue por varias vías (historial, catch-up y tiempo real).
  // En modo lote (`batch`) no se escribe disco por mensaje ni se registra cada
  // texto: el historial se persiste e informa una vez por tanda.
  const procesarMensaje = (msg, origen, { batch = false, silencioso = false } = {}) => {
    const id = msg?.key?.id || '(sin id)'
    const jid = msg?.key?.remoteJid || '(sin jid)'
    let contexto = false
    let documento = false

    // ¿Notificación de historial de WhatsApp? Log del antes/después: si se
    // ve aquí pero NO llega 'messaging-history.set', el fallo es interno de
    // Baileys (descarga/descifrado del blob).
    const histNotif = msg?.message?.protocolMessage?.historySyncNotification
    if (histNotif && !silencioso) {
      dbg(`BAILEYS [${origen}] notificación de SINCRONIZACIÓN DE HISTORIAL recibida:`, {
        syncType: histNotif.syncType,
        id,
        jid,
      })
    }

    const infoDoc = extraerDocumento(msg)
    if (handlers.onChatMessage && esContexto(msg)) {
      const ts = msg.messageTimestamp ? Number(msg.messageTimestamp) * 1000 : Date.now()
      const ch = extraerChat(msg)
      handlers.onChatMessage(msg, {
        remoteJid: jid,
        participant: msg.key?.participant || '',
        fromMe: !!msg.key.fromMe,
        ts: new Date(ts).toISOString(),
        ...ch,
      }, { batch })
      contexto = true
      if (!silencioso) {
        dbg(`BAILEYS [${origen}] contexto:`, { id, jid, kind: ch.kind, filename: ch.filename || '', texto: ch.text.slice(0, 80) })
      }
    } else if (!infoDoc && !silencioso) {
      dbg(`BAILEYS [${origen}] mensaje SIN contenido registrable:`, { id, jid, tieneProtocolo: !!(msg?.message?.protocolMessage) })
    }

    if (infoDoc && handlers.onDocument) {
      handlers.onDocument(msg, infoDoc, { batch })
      documento = true
      if (!silencioso) {
        dbg(`BAILEYS [${origen}] DOCUMENTO registrado:`, { id, jid, filename: infoDoc.filename, mime: infoDoc.mime, size: infoDoc.size, fromMe: !!msg.key.fromMe })
      }
    }
    return { contexto, documento }
  }

  const despachar = (messages, origen) => {
    for (const msg of messages || []) {
      try {
        procesarMensaje(msg, origen)
      } catch (e) {
        dbg(`ERROR BAILEYS [${origen}] procesando mensaje ${msg?.key?.id || '?'}:`, e?.stack || String(e))
      }
    }
  }

  // Lotes grandes (historial al vincular o catch-up): se procesan por tandas
  // pequeñas cediendo el event loop entre ellas. Así /api/status y la web
  // siguen respondiendo aunque WhatsApp entregue miles de mensajes de golpe.
  const procesarLote = async (messages, origen) => {
    const total = messages?.length || 0
    const inicio = Date.now()
    let chats = 0
    let docs = 0
    let errores = 0
    for (let i = 0; i < total; i++) {
      try {
        const r = procesarMensaje(messages[i], origen, { batch: true, silencioso: true })
        if (r.contexto) chats++
        if (r.documento) docs++
      } catch (e) {
        errores++
        dbg(`ERROR BAILEYS [${origen}] procesando mensaje ${messages[i]?.key?.id || '?'}:`, e?.stack || String(e))
      }
      const esFin = i === total - 1
      if ((i + 1) % TAMANO_TANDA_HISTORIAL === 0 || esFin) {
        try {
          handlers.onHistoryProgress?.({ origen, procesados: i + 1, total, chats, docs, errores })
        } catch (e) {
          dbg(`ERROR BAILEYS [${origen}] guardando progreso del lote:`, e?.stack || String(e))
        }
        // Ceder el event loop para atender HTTP, timers y el WebSocket.
        if (!esFin) await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    const resumen = { origen, total, chats, docs, errores, duracionMs: Date.now() - inicio }
    try { handlers.onHistoryEnd?.(resumen) } catch (e) {
      dbg(`ERROR BAILEYS [${origen}] cerrando lote:`, e?.stack || String(e))
    }
    dbg('BAILEYS lote procesado:', resumen)
  }

  const encolarLote = (messages, origen) => {
    if (!Array.isArray(messages) || !messages.length) return
    cadenaHistorial = cadenaHistorial
      .then(() => procesarLote(messages, origen))
      .catch((e) => dbg(`ERROR BAILEYS [${origen}] procesando lote:`, e?.stack || String(e)))
  }

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    // A: 'append' = mensajes acumulados mientras el socket estuvo caído
    // (catch-up "offline" al reconectar) y notificaciones; 'notify' =
    // mensajes nuevos en tiempo real. Antes solo se veía 'notify' y los
    // documentos recibidos con el equipo apagado se perdían.
    dbg(`BAILEYS messages.upsert:`, { type, cantidad: messages?.length || 0 })
    if (type !== 'notify' && type !== 'append') return
    if (handlers.onMessage) handlers.onMessage()
    if (type === 'append' && (messages?.length || 0) > TAMANO_TANDA_HISTORIAL) {
      encolarLote(messages, `upsert:${type}`)
    } else {
      despachar(messages, `upsert:${type}`)
    }
  })

  // B: historial sincronizado que el teléfono envía al vincular un dispositivo
  // (y, en algunos casos, en reconexiones). No se toca lastMessageAt: son
  // mensajes antiguos, no llegadas nuevas.
  sock.ev.on('messaging-history.set', ({ chats, contacts, messages, isLatest, progress, syncType }) => {
    dbg('BAILEYS messaging-history.set RECIBIDO:', {
      chats: chats?.length || 0,
      contacts: contacts?.length || 0,
      messages: messages?.length || 0,
      syncType,
      progress,
      isLatest,
    })
    // El historial trae los nombres de los contactos: guardarlos antes de
    // registrar los mensajes, para que el remitente salga legible.
    for (const c of contacts || []) guardarContacto(c)
    if (Array.isArray(messages) && messages.length) encolarLote(messages, 'historial')
    else dbg('BAILEYS messaging-history.set sin mensajes (solo chats/contactos)')
  })
}

function reconectar(handlers) {
  clearTimeout(timerReconexion)
  intento++
  // backoff simple: 2s, 4s, 8s… máx 30s. La app reinicia la conexión sola
  // (además del Restart del servicio systemd si llegara a caerse el proceso).
  const retraso = Math.min(30_000, 1000 * 2 ** Math.min(intento, 5))
  dbg(`BAILEYS reconectando en ${Math.round(retraso / 1000)} s (intento ${intento})`)
  logger.warn(`Reconectando en ${Math.round(retraso / 1000)} s (intento ${intento})`)
  timerReconexion = setTimeout(() => {
    conectar(handlers).catch((err) => {
      dbg('ERROR BAILEYS al conectar (se reintentará):', err?.stack || String(err))
      logger.error({ err }, 'Error al conectar con Baileys')
      reconectar(handlers)
    })
  }, retraso)
}

/**
 * Arranca el proceso de conexión (una sola vez). handlers:
 *   onMessage()  → se dispara con cada mensaje nuevo (para lastMessageAt)
 *   onDocument(msg, info) → se dispara con cada documento/imagen recibida
 *   onChatMessage(msg, info) → se dispara con cada mensaje nuevo (contexto del chat)
 */
export function start(handlers = {}) {
  fs.mkdirSync(AUTH_DIR, { recursive: true })
  estado.requiresQr = !fs.existsSync(path.join(AUTH_DIR, 'creds.json'))
  estado.loggedIn = !estado.requiresQr
  dbg('BAILEYS start():', { requiereQr: estado.requiresQr, hayCreds: !estado.requiresQr, authDir: AUTH_DIR })
  conectar(handlers).catch((err) => {
    dbg('ERROR BAILEYS al iniciar (se reintentará):', err?.stack || String(err))
    logger.error({ err }, 'Error al iniciar Baileys; se reintentará')
    reconectar(handlers)
  })
}
