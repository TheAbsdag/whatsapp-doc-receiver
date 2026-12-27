// Cola FIFO de impresión del cliente web. Un documento a la vez, sin duplicados.
// Guarda los documentos completos para no perder trabajos al cambiar filtros o página.
export function crearColaImpresion({ procesar, alCambiar = () => {} } = {}) {
  if (typeof procesar !== 'function') throw new TypeError('procesar debe ser una función')

  const pendientes = []
  let actual = null
  let ejecutando = false

  function estado() {
    return {
      actual: actual ? actual.doc : null,
      pendientes: pendientes.map((item) => item.doc),
      total: (actual ? 1 : 0) + pendientes.length,
    }
  }

  function notificar() {
    try { alCambiar(estado()) } catch { /* la UI no debe detener la cola */ }
  }

  function estaEnCola(id) {
    return (!!actual && actual.doc.id === id) || pendientes.some((item) => item.doc.id === id)
  }

  async function ejecutar() {
    if (ejecutando) return
    ejecutando = true
    try {
      while (pendientes.length) {
        const item = pendientes.shift()
        actual = item
        notificar()
        let ok = false
        let error = null
        try {
          await procesar(item.doc)
          ok = true
        } catch (e) {
          error = e
        }
        actual = null
        notificar()
        try { await item.alTerminar?.(ok, error) } catch { /* un callback roto no bloquea la cola */ }
      }
    } finally {
      actual = null
      ejecutando = false
      notificar()
    }
  }

  function agregar(doc, alTerminar) {
    if (!doc || doc.id == null || estaEnCola(doc.id)) return false
    pendientes.push({ doc, alTerminar })
    notificar()
    void ejecutar()
    return true
  }

  function vaciarPendientes() {
    const n = pendientes.length
    pendientes.length = 0
    notificar()
    return n
  }

  return { agregar, estaEnCola, vaciarPendientes, estado }
}
