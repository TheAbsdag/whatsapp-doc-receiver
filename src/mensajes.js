// Utilidades para interpretar mensajes de WhatsApp: desempaquetan los
// contenedores (view-once, ephemeral, documento con leyenda) y validan que la
// media tenga metadatos suficientes para descargarse.
import { normalizeMessageContent } from '@whiskeysockets/baileys'
import { contactosGet } from './store.js'

function contenido(msg) {
  return normalizeMessageContent(msg?.message) || {}
}

/** ¿La media trae lo mínimo que Baileys necesita para descargarla y descifrarla? */
export function mediaDescargable(m) {
  if (!m || typeof m !== 'object') return false
  return (!!m.url || !!m.thumbnailDirectPath) && !!m.mediaKey
}

/** Extrae la info de un documento/imagen descargable; null si no es media o es un stub sin datos. */
export function extraerDocumento(msg) {
  const m = contenido(msg)
  const doc = m.documentMessage
  const img = m.imageMessage
  const media = doc || img
  if (!media || !mediaDescargable(media)) return null
  const jid = msg.key?.remoteJid || ''
  return {
    kind: img ? 'imagen' : 'documento',
    filename: doc ? String(media.fileName || '') : '',
    mime: media.mimetype || (img ? 'image/jpeg' : 'application/octet-stream'),
    size: Number(media.fileLength || 0),
    caption: String(media.caption || media.captions?.[0]?.caption || ''),
    // Apodo del mensaje → nombre guardado del contacto (historial trae @lid sin
    // pushName) → participante → jid: así se muestra un nombre legible.
    from: msg.pushName || contactosGet(jid) || msg.participant || jid,
  }
}

/** Info mínima de cualquier mensaje (texto, documento o imagen) para el contexto del chat. */
export function extraerChat(msg) {
  const m = contenido(msg)
  const doc = m.documentMessage
  const img = m.imageMessage
  const media = doc || img
  const text = String(m.conversation || m.extendedTextMessage?.text || m.caption || '')
  return {
    kind: media ? (img ? 'imagen' : 'documento') : text ? 'texto' : 'otro',
    text,
    filename: doc ? String(doc.fileName || '') : '',
    mime: media ? String(media.mimetype || '') : '',
  }
}

/**
 * ¿Es un mensaje con contenido de chat (texto, documento o imagen)?
 * Filtra protocolMessage (sincronización, revocaciones, ediciones), reacciones,
 * llamadas y demás ruido que llega por 'append' y por el historial.
 */
export function esContexto(msg) {
  const m = contenido(msg)
  if (!m || m.protocolMessage) return false
  return !!(m.conversation || m.extendedTextMessage || m.documentMessage || m.imageMessage)
}

/**
 * Un registro se muestra en la bandeja solo si puede abrirse/imprimirse:
 * ya está descargado localmente, o el mensaje conserva media descargable.
 */
export function registroDescargable(doc) {
  if (doc?.status === 'downloaded' && doc?.path) return true
  return !!extraerDocumento(doc?.message)
}

/** Código HTTP de un fallo de Axios o Boom (Baileys). */
export function estadoHttpError(error) {
  return error?.response?.status ?? error?.output?.statusCode ?? error?.statusCode ?? null
}

/** WhatsApp responde 403/404/410 cuando la URL de la media caducó; se puede pedir reenvío. */
export function requiereReenvioMedia(error) {
  return [403, 404, 410].includes(estadoHttpError(error))
}

/** Mensaje legible para la UI; evita mostrar "Request failed with status code 403". */
export function mensajeErrorDescarga(error) {
  if (requiereReenvioMedia(error)) {
    return 'El archivo expiró en WhatsApp o no se pudo recuperar (media vencida).'
  }
  return error?.message || String(error)
}
