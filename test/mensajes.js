// Pruebas de validación de mensajes: view-once, ephemeral y stubs sin media.
import assert from 'node:assert/strict'
import { extraerDocumento, extraerChat, esContexto, registroDescargable, mediaDescargable } from '../src/mensajes.js'

const clave = (id) => ({ id, remoteJid: '573001112233@s.whatsapp.net', fromMe: false })

const mediaImagen = {
  url: 'https://example.invalid/imagen', mediaKey: Buffer.from('clave'), mimetype: 'image/jpeg',
  fileLength: 1234, caption: 'foto de prueba', viewOnce: true,
}
const mediaDoc = {
  url: 'https://example.invalid/doc', mediaKey: Buffer.from('clave'), mimetype: 'application/pdf',
  fileLength: 4321, fileName: 'factura.pdf', caption: 'factura',
}

const viewOnce = {
  key: clave('V1'),
  message: { viewOnceMessageV2: { message: { imageMessage: mediaImagen } } },
}
const docConLeyenda = {
  key: clave('D1'),
  message: { documentWithCaptionMessage: { message: { documentMessage: mediaDoc } } },
}
const ephemeral = {
  key: clave('E1'),
  message: { ephemeralMessage: { message: { imageMessage: { ...mediaImagen, viewOnce: false } } } },
}
const stubViewOnce = {
  key: clave('STUB1'),
  message: { imageMessage: { mimetype: 'image/jpeg', viewOnce: true, caption: 'ya visto' }, messageContextInfo: {} },
}
const soloClave = {
  key: clave('K1'),
  message: { imageMessage: { mediaKey: Buffer.from('clave'), mimetype: 'image/jpeg' } },
}

assert.equal(mediaDescargable(mediaImagen), true, 'imagen con url y mediaKey es descargable')
assert.equal(mediaDescargable(stubViewOnce.message.imageMessage), false, 'stub sin url ni mediaKey no es descargable')
assert.equal(mediaDescargable(soloClave.message.imageMessage), false, 'mediaKey sin url no alcanza para descargar')

const infoViewOnce = extraerDocumento(viewOnce)
assert.ok(infoViewOnce, 'desempaqueta viewOnceMessageV2 y detecta la imagen')
assert.equal(infoViewOnce.kind, 'imagen')
assert.equal(infoViewOnce.caption, 'foto de prueba')
assert.equal(infoViewOnce.mime, 'image/jpeg')
assert.equal(esContexto(viewOnce), true, 'el mensaje view-once cuenta como contexto')
assert.equal(extraerChat(viewOnce).kind, 'imagen')

const infoDoc = extraerDocumento(docConLeyenda)
assert.ok(infoDoc, 'desempaqueta documentWithCaptionMessage')
assert.equal(infoDoc.kind, 'documento')
assert.equal(infoDoc.filename, 'factura.pdf')

const infoEfimero = extraerDocumento(ephemeral)
assert.ok(infoEfimero, 'desempaqueta ephemeralMessage')
assert.equal(infoEfimero.kind, 'imagen')

assert.equal(extraerDocumento(stubViewOnce), null, 'stub de view-once sin media no se detecta como documento')
assert.equal(extraerDocumento(soloClave), null, 'media sin url no se detecta como documento')
assert.equal(esContexto(soloClave), true, 'el mensaje sigue existiendo como contexto del chat')
assert.equal(extraerDocumento({ key: clave('P1'), message: { protocolMessage: {} } }), null)
assert.equal(esContexto({ key: clave('P1'), message: { protocolMessage: {} } }), false)

assert.equal(registroDescargable({ status: 'pending', message: stubViewOnce }), false, 'registro pendiente sin media descargable se oculta')
assert.equal(registroDescargable({ status: 'pending', message: viewOnce }), true, 'registro view-once con media descargable se muestra')
assert.equal(registroDescargable({ status: 'downloaded', path: 'C:/docs/a.jpg', message: stubViewOnce }), true, 'archivo ya descargado sigue visible aunque el mensaje no tenga URL')
assert.equal(registroDescargable({ status: 'downloaded', path: null, message: stubViewOnce }), false, 'descargado sin ruta local no se considera disponible')

console.log('MENSAJES OK — validación de view-once, contenedores y stubs sin media')
