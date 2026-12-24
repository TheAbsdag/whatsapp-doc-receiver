// Tests de la actualización desde la web (sin red real, sin tocar la app real):
//   node test/update.js
// Usa un .tar.gz real creado con el `tar` del sistema y un fetch simulado.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const TMP = path.join(AQUI, '.tmp-update')
fs.rmSync(TMP, { recursive: true, force: true })
fs.mkdirSync(TMP, { recursive: true })
process.env.WHATSAPP_DOC_RECEIVER_DATA_DIR = path.join(TMP, 'data')
process.env.WHATSAPP_DOC_RECEIVER_DEBUG_LOG = path.join(TMP, 'receptor-debug.log')

const upd = await import('../src/update.js')
const { createApp } = await import('../src/index.js')

let fallos = 0
function ok(cond, msg) {
  if (cond) console.log('  ✔ ' + msg)
  else { fallos++; console.error('  ✘ ' + msg) }
}
function mk(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}
const sha = (c) => c.repeat(40)

// ---------------------------------------------------------------------------
console.log('\n[1] infoInstalada / estado')
{
  const a = path.join(TMP, 'inst-a')
  mk(path.join(a, 'package.json'), JSON.stringify({ version: '1.2.0' }))
  mk(path.join(a, 'data', 'update.json'), JSON.stringify({ commit: 'cafe1' }))
  const r = upd.infoInstalada(a)
  ok(r.version === '1.2.0' && r.commit === 'cafe1', 'lee versión de package.json y commit de data/update.json')

  const b = path.join(TMP, 'inst-b')
  mk(path.join(b, 'package.json'), JSON.stringify({ version: '1.1.0' }))
  mk(path.join(b, '.git', 'refs', 'heads', 'main'), 'a7bd047\n')
  ok(upd.infoInstalada(b).commit === 'a7bd047', 'sin update.json cae al commit de .git/refs/heads/main')

  const c = path.join(TMP, 'inst-c')
  fs.mkdirSync(c, { recursive: true })
  const rc = upd.infoInstalada(c)
  ok(rc.commit === null && rc.version === '0', 'sin pistas → versión 0 y commit null')

  const respuesta = (s) => new Response(JSON.stringify({
    sha: s, commit: { committer: { date: '2026-12-24T00:00:00Z' }, message: 'feat: algo\n\ndetalle' },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  const fetchRemoto = async () => respuesta('bbbbbbbb')

  const e1 = await upd.estado({ appDir: a, fetchImpl: fetchRemoto })
  ok(e1.available === true && e1.latest.commit === 'bbbbbbbb' && e1.latest.message === 'feat: algo', 'hay actualización cuando el commit remoto difiere')

  fs.writeFileSync(path.join(a, 'data', 'update.json'), JSON.stringify({ commit: 'bbbbbbbb' }))
  const e2 = await upd.estado({ appDir: a, fetchImpl: fetchRemoto })
  ok(e2.available === false, 'al día cuando coincide el commit')

  const e3 = await upd.estado({ appDir: a, fetchImpl: async () => { throw new Error('sin red') } })
  ok(e3.latest === null && e3.available === false && /sin red/.test(e3.error), 'red caída → no lanza, informa error')
}

// ---------------------------------------------------------------------------
console.log('\n[2] aplicar(): overlay + preservación + npm condicional')
function crearTar(nombre, archivos) {
  const base = path.join(TMP, 'releases', nombre)
  const raiz = path.join(base, 'whatsapp-doc-receiver-main')
  for (const [rel, cont] of Object.entries(archivos)) mk(path.join(raiz, rel), cont)
  const tgz = path.join(base, 'release.tar.gz')
  const r = spawnSync('tar', ['-czf', tgz, '-C', base, 'whatsapp-doc-receiver-main'], { encoding: 'utf8' })
  ok(r.status === 0 && fs.existsSync(tgz), `tarball de prueba creado con tar (${nombre})`)
  return fs.readFileSync(tgz)
}
function fetchConTgz(tgz, commit) {
  return async (url) => {
    if (String(url).includes('/commits/main')) {
      return new Response(JSON.stringify({ sha: commit, commit: { committer: { date: '2026-12-24T00:00:00Z' }, message: 'update' } }), { status: 200 })
    }
    if (String(url).includes('codeload.github.com')) return new Response(tgz, { status: 200 })
    return new Response('', { status: 404 })
  }
}
function appDePrueba(nombre) {
  const dir = path.join(TMP, nombre)
  mk(path.join(dir, 'src', 'a.js'), 'viejo')
  mk(path.join(dir, 'data', 'documents.json'), '[{"id":"1"}]')
  mk(path.join(dir, 'config.json'), JSON.stringify({ printer: 'HP' }))
  mk(path.join(dir, '.git', 'refs', 'heads', 'main'), 'a7bd047\n')
  mk(path.join(dir, 'node_modules', 'pkg', 'index.js'), 'dep')
  mk(path.join(dir, 'docs', 'viejo.md'), 'doc local')
  mk(path.join(dir, 'package.json'), JSON.stringify({ name: 'whatsapp-doc-receiver', version: '1.1.0', dependencies: {} }))
  mk(path.join(dir, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3 }))
  return dir
}
const pkgIgual = JSON.stringify({ name: 'whatsapp-doc-receiver', version: '1.1.0', dependencies: {} })
{
  const commit = sha('1')
  const tgz = crearTar('mismo-pkg', {
    'src/a.js': 'nuevo',
    'src/b.js': 'archivo nuevo',
    'data/documents.json': 'NO DEBE PISAR',
    'config.json': '{"printer":"OTRA"}',
    'docs/viejo.md': 'NO DEBE PISAR',
    'node_modules/pkg/index.js': 'NO DEBE PISAR',
    '.git/refs/heads/main': 'malo\n',
    'package.json': pkgIgual,
    'package-lock.json': JSON.stringify({ lockfileVersion: 3 }),
  })
  const dir = appDePrueba('app-a')
  const llamadas = []
  const run = async (bin, args, opts) => {
    llamadas.push({ bin, args, opts })
    if (bin === 'tar') return upd.ejecutar(bin, args, opts)
    return { code: 0, stderr: '' }
  }
  const r = await upd.aplicar({ appDir: dir, repo: 'x/y', fetchImpl: fetchConTgz(tgz, commit), run })
  ok(r.commit === commit && r.deps === false, 'devuelve commit y deps:false (package.json/lock iguales)')
  ok(fs.readFileSync(path.join(dir, 'src', 'a.js'), 'utf8') === 'nuevo', 'archivo existente actualizado')
  ok(fs.existsSync(path.join(dir, 'src', 'b.js')), 'archivo nuevo copiado')
  ok(fs.readFileSync(path.join(dir, 'data', 'documents.json'), 'utf8') === '[{"id":"1"}]' && !fs.existsSync(path.join(dir, 'data', 'documents.json.old')), 'data/ intacto')
  ok(fs.existsSync(path.join(dir, 'data', 'update.json')), 'data/update.json escrito')
  ok(JSON.parse(fs.readFileSync(path.join(dir, 'data', 'update.json'), 'utf8')).commit === commit, 'update.json guarda el commit')
  ok(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).printer === 'HP', 'config.json intacto')
  ok(fs.readFileSync(path.join(dir, '.git', 'refs', 'heads', 'main'), 'utf8').includes('a7bd047'), '.git intacto')
  ok(fs.existsSync(path.join(dir, 'node_modules', 'pkg', 'index.js')), 'node_modules intacto')
  ok(fs.readFileSync(path.join(dir, 'docs', 'viejo.md'), 'utf8') === 'doc local', 'docs intacto')
  ok(!llamadas.some((c) => c.bin !== 'tar' && c.bin !== 'npm' && c.bin !== 'npm.cmd'), 'solo se invocó tar')
  ok(!llamadas.some((c) => c.bin === 'npm'), 'npm no se ejecutó sin cambios de dependencias')
  ok(!fs.existsSync(path.join(dir, 'data', '.update')), 'carpeta temporal de trabajo eliminada')
}
{
  const commit = sha('2')
  const tgz = crearTar('pkg-nuevo', {
    'package.json': JSON.stringify({ name: 'whatsapp-doc-receiver', version: '1.2.0', dependencies: { nueva: '1.0.0' } }),
    'package-lock.json': JSON.stringify({ lockfileVersion: 3, version: '1.2.0' }),
    'src/a.js': 'nuevo',
  })
  const dir = appDePrueba('app-b')
  const llamadas = []
  const run = async (bin, args, opts) => {
    llamadas.push({ bin, args, opts })
    if (bin === 'tar') return upd.ejecutar(bin, args, opts)
    return { code: 0, stderr: '' }
  }
  const r = await upd.aplicar({ appDir: dir, repo: 'x/y', fetchImpl: fetchConTgz(tgz, commit), run })
  const npm = llamadas.find((c) => c.bin !== 'tar' && c.args.some((a) => String(a).includes('install')))
  ok(r.deps === true && !!npm && npm.opts.cwd === dir, 'package.json cambió → corre npm install en appDir')
}
{
  const commit = sha('3')
  const tgz = crearTar('pkg-nuevo-falla', {
    'package.json': JSON.stringify({ name: 'whatsapp-doc-receiver', version: '1.2.0', dependencies: { nueva: '1.0.0' } }),
    'src/a.js': 'nuevo',
  })
  const dir = appDePrueba('app-c')
  const run = async (bin, args, opts) => {
    if (bin === 'tar') return upd.ejecutar(bin, args, opts)
    return { code: 1, stderr: 'boom npm' }
  }
  let error = null
  try { await upd.aplicar({ appDir: dir, repo: 'x/y', fetchImpl: fetchConTgz(tgz, commit), run }) } catch (e) { error = e }
  ok(error && /npm install/.test(error.message), 'npm install falla → lanza error legible')
  ok(!fs.existsSync(path.join(dir, 'data', 'update.json')), 'npm falla → NO registra update.json')
}
{
  const dir = appDePrueba('app-d')
  mk(path.join(dir, 'src', 'intocable.js'), 'sigo')
  const fetchError = async (url) => {
    if (String(url).includes('/commits/main')) {
      return new Response(JSON.stringify({ sha: sha('4'), commit: { message: 'x' } }), { status: 200 })
    }
    return new Response('', { status: 500 })
  }
  let error = null
  try { await upd.aplicar({ appDir: dir, repo: 'x/y', fetchImpl: fetchError }) } catch (e) { error = e }
  ok(error && /HTTP 500/.test(error.message), 'descarga HTTP 500 → error legible')
  ok(fs.readFileSync(path.join(dir, 'src', 'intocable.js'), 'utf8') === 'sigo' && !fs.existsSync(path.join(dir, 'data', 'update.json')), 'error de descarga → no toca archivos')
  ok(!fs.existsSync(path.join(dir, 'data', '.update')), 'error de descarga → limpia temporal')
}

// ---------------------------------------------------------------------------
console.log('\n[3] bajoServicio / salirParaReiniciar')
{
  ok(upd.bajoServicio({ platform: 'linux', env: { INVOCATION_ID: 'x' } }) === true, 'linux con INVOCATION_ID → bajo servicio')
  ok(upd.bajoServicio({ platform: 'linux', env: {} }) === false, 'linux sin INVOCATION_ID → manual')
  ok(upd.bajoServicio({ platform: 'win32', taskExiste: () => true }) === true, 'win32 con tarea registrada → bajo servicio')
  ok(upd.bajoServicio({ platform: 'win32', taskExiste: () => false }) === false, 'win32 sin tarea → manual')
  ok(upd.bajoServicio({ platform: 'darwin', env: {} }) === false, 'plataforma desconocida → manual')
  let salida = null
  upd.salirParaReiniciar({ delayMs: 0, exit: (c) => { salida = c } })
  await new Promise((r) => setTimeout(r, 30))
  ok(salida === 1, 'salirParaReiniciar llama exit(1) (el supervisor reinicia)')
}

// ---------------------------------------------------------------------------
console.log('\n[4] Endpoints /api/update/status y POST /api/update')
{
  const cfg = { port: 0, host: '127.0.0.1', downloadsDir: path.join(TMP, 'descargas'), printer: '', persistConfig: false }
  const apiFake = { getStatus: () => ({ connected: true, loggedIn: true, requiresQr: false }), getQrString: () => null, downloadMedia: async () => Buffer.from('') }
  let aplicarLlamadas = 0
  let fallar = null
  let espera = null
  let bajo = false
  let salidas = 0
  const updaterFake = {
    estado: async () => ({ version: '1.2.0', installedCommit: 'aaa', latest: { commit: 'bbb', date: null, message: 'x' }, available: true }),
    aplicar: async () => {
      aplicarLlamadas++
      if (fallar) throw fallar
      if (espera) await espera
      return { commit: 'bbb', deps: false }
    },
    bajoServicio: () => bajo,
    salirParaReiniciar: () => { salidas++ },
  }
  const server = createApp({ config: cfg, api: apiFake, updater: updaterFake }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}`
  const pedir = async (ruta, opts = {}) => {
    const res = await fetch(base + ruta, { ...opts, headers: { 'Content-Type': 'application/json' } })
    return { status: res.status, data: await res.json().catch(() => ({})) }
  }
  const st = await pedir('/api/update/status')
  ok(st.status === 200 && st.data.available === true && st.data.latest.commit === 'bbb', 'GET /api/update/status devuelve el estado')

  const html = await (await fetch(base + '/')).text()
  ok(html.includes('id="btn-update"') && html.includes('id="update-estado"'), 'la página trae el botón y el estado de actualización')
  const js = await (await fetch(base + '/app.js')).text()
  ok(js.includes('actualizarApp') && js.includes('/api/update/status') && js.includes('/api/update'), 'app.js trae la lógica de actualizar')

  const r1 = await pedir('/api/update', { method: 'POST' })
  ok(r1.status === 200 && r1.data.ok === true && r1.data.commit === 'bbb' && r1.data.restarting === false, 'POST /api/update ok con restarting:false si es manual')
  ok(aplicarLlamadas === 1, 'aplicar() se llamó una vez')

  // Concurrencia: el segundo POST mientras el primero sigue → 409
  let soltar
  espera = new Promise((r) => { soltar = r })
  const p1 = pedir('/api/update', { method: 'POST' })
  await new Promise((r) => setTimeout(r, 100))
  const p2 = await pedir('/api/update', { method: 'POST' })
  ok(p2.status === 409 && /en curso/.test(p2.data.error), 'segundo POST simultáneo → 409 "en curso"')
  soltar()
  const rp1 = await p1
  espera = null
  ok(rp1.status === 200, 'el primero termina 200')
  ok(aplicarLlamadas === 2, 'el 409 no volvió a llamar a aplicar()')

  // Error de aplicar → 500 con mensaje
  fallar = new Error('sin red')
  const r3 = await pedir('/api/update', { method: 'POST' })
  fallar = null
  ok(r3.status === 500 && /sin red/.test(r3.data.error), 'error de aplicar → 500 con mensaje')

  // Bajo servicio → restarting:true y sale (fake) para que el supervisor reinicie
  bajo = true
  const r4 = await pedir('/api/update', { method: 'POST' })
  ok(r4.status === 200 && r4.data.restarting === true, 'POST con supervisor → restarting:true')
  await new Promise((r) => setTimeout(r, 350))
  ok(salidas === 1, 'programa la salida para reiniciar (salirParaReiniciar)')
  bajo = false

  await new Promise((r) => server.close(r))
}

console.log(`\n${fallos === 0 ? 'UPDATE OK — todas las comprobaciones pasaron' : `UPDATE CON ${fallos} FALLOS`}`)
process.exit(fallos === 0 ? 0 : 1)
