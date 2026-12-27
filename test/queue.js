// Prueba mínima de la cola FIFO de impresión del cliente web.
// Usa el módulo real que carga el navegador; no necesita DOM.
import assert from 'node:assert/strict'
import { crearColaImpresion } from '../src/web/queue.js'

const asentar = async () => {
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
}

const llamadas = []
const compuertas = []
const eventos = []
let cambios = 0

const cola = crearColaImpresion({
  procesar: (doc) => new Promise((resolve, reject) => {
    llamadas.push(doc.id)
    compuertas.push({ resolve, reject })
  }),
  alCambiar: () => { cambios++ },
})

assert.equal(cola.agregar({ id: 'a' }, (ok) => eventos.push(`a:${ok}`)), true)
await asentar()
assert.deepEqual(llamadas, ['a'], 'el primer documento empieza de inmediato')
assert.equal(cola.agregar({ id: 'a' }), false, 'no duplica el documento que se está imprimiendo')
assert.equal(cola.agregar({ id: 'b' }, (ok, error) => eventos.push(`b:${ok}:${error?.message || ''}`)), true)
assert.equal(cola.agregar({ id: 'b' }), false, 'no duplica un documento pendiente')
assert.equal(cola.agregar({ id: 'c' }, (ok) => eventos.push(`c:${ok}`)), true)
assert.deepEqual(cola.estado().pendientes.map((d) => d.id), ['b', 'c'], 'mantiene el orden FIFO')
assert.deepEqual(eventos, [], 'no avisa terminado hasta que la impresión termina')

compuertas[0].resolve()
await asentar()
assert.deepEqual(llamadas, ['a', 'b'], 'pasa al siguiente solo después de terminar el anterior')
assert.deepEqual(eventos, ['a:true'], 'el callback de la vista previa recibe el resultado de su documento')
assert.equal(cola.estado().actual.id, 'b')

compuertas[1].reject(new Error('lp falló'))
await asentar()
assert.deepEqual(llamadas, ['a', 'b', 'c'], 'un fallo no bloquea el siguiente documento')
assert.ok(eventos.includes('b:false:lp falló'), 'el fallo llega al callback de ese documento')
assert.ok(!eventos.includes('c:true'), 'el siguiente documento sigue en curso')

assert.equal(cola.agregar({ id: 'd' }), true)
assert.equal(cola.vaciarPendientes(), 1, 'vaciar elimina solo los pendientes')
assert.deepEqual(cola.estado().pendientes, [], 'no quedan pendientes después de vaciar')
assert.equal(cola.estado().actual.id, 'c', 'el trabajo en curso no se cancela')
assert.equal(cola.agregar({ id: 'c' }), false, 'el trabajo en curso sigue bloqueando duplicados')

compuertas[2].resolve()
await asentar()
assert.deepEqual(eventos, ['a:true', 'b:false:lp falló', 'c:true'], 'todos los callbacks reciben su resultado')
assert.equal(cola.estado().actual, null, 'la cola queda libre al terminar')
assert.equal(cola.estado().total, 0)
assert.ok(cambios > 0, 'notifica cambios de estado a la interfaz')

assert.equal(cola.agregar({ id: 'c' }), true, 'permite volver a imprimir un documento ya terminado')
await asentar()
compuertas[3].resolve()
await asentar()
assert.equal(llamadas[3], 'c', 'un documento terminado puede entrar de nuevo a la cola')

console.log('COLA DE IMPRESIÓN OK — FIFO, deduplicación, callbacks y manejo de errores')
