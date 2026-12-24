// Actualización (e instalación de archivos y dependencias) desde la propia web,
// SIN git: se baja el .tar.gz oficial del último commit de main en GitHub, se
// extrae con el `tar` del sistema y se copia sobre la carpeta de la app.
// - infoInstalada(): versión y commit instalados (data/update.json o .git).
// - ultimoCommit(): último commit de main según la API de GitHub.
// - estado(): ¿hay actualización disponible? (lo usa GET /api/update/status)
// - aplicar(): descarga + overlay + npm install si hace falta + data/update.json.
// - bajoServicio()/salirParaReiniciar(): si la app corre bajo systemd / Tarea
//   programada, sale con código 1 y el supervisor la vuelve a arrancar.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dbg } from './diag.js'
import { readJson, writeJsonAtomic } from './files.js'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

export const REPO = 'TheAbsdag/whatsapp-doc-receiver'

// Entradas que NUNCA se pisan al actualizar (datos del usuario y del repo).
const NO_COPIAR = new Set(['data', 'config.json', '.git', 'node_modules', 'docs'])

function leerTexto(file) {
  try { return fs.readFileSync(file, 'utf8') } catch { return null }
}

/** { version, commit } de lo instalado en appDir. */
export function infoInstalada(appDir = ROOT) {
  let version = '0'
  try {
    version = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version || '0'
  } catch { /* versión desconocida */ }
  const reg = readJson(path.join(appDir, 'data', 'update.json'), null)
  let commit = reg && typeof reg.commit === 'string' ? reg.commit : null
  if (!commit) {
    // Instalaciones que eran un clon git: el commit local sale de la rama main.
    try { commit = fs.readFileSync(path.join(appDir, '.git', 'refs', 'heads', 'main'), 'utf8').trim() || null } catch { /* copia manual */ }
  }
  return { version, commit }
}

/** Último commit de main en GitHub: { commit, date, message }. Lanza si falla. */
export async function ultimoCommit({ repo = REPO, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(`https://api.github.com/repos/${repo}/commits/main`, {
    headers: { 'User-Agent': 'whatsapp-doc-receiver', Accept: 'application/vnd.github+json' },
  })
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al consultar la última versión`)
  const data = await res.json()
  if (!data?.sha) throw new Error('GitHub no devolvió el commit de main')
  return {
    commit: data.sha,
    date: data.commit?.committer?.date || data.commit?.author?.date || null,
    message: String(data.commit?.message || '').split('\n')[0],
  }
}

/** Estado para la web; nunca lanza. */
export async function estado({ appDir = ROOT, repo = REPO, fetchImpl = fetch } = {}) {
  const { version, commit } = infoInstalada(appDir)
  try {
    const latest = await ultimoCommit({ repo, fetchImpl })
    return { version, installedCommit: commit, latest, available: commit !== latest.commit }
  } catch (e) {
    return { version, installedCommit: commit, latest: null, available: false, error: e?.message || String(e) }
  }
}

/** Ejecuta un binario sin shell y devuelve { code, stderr }. */
export function ejecutar(bin, args, opts = {}) {
  return new Promise((resolve) => {
    let err = ''
    let p
    try {
      p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], ...opts })
    } catch (e) {
      resolve({ code: -1, stderr: String(e?.message || e) })
      return
    }
    p.stderr.on('data', (d) => { err += String(d) })
    p.on('error', (e) => resolve({ code: -1, stderr: String(e?.message || e) }))
    p.on('close', (code) => resolve({ code, stderr: err.trim() }))
  })
}

/**
 * Descarga el último main de GitHub y lo aplica sobre appDir.
 * Conserva data/, config.json, .git/, node_modules/ y docs/. Corre npm install
 * solo si package.json o package-lock.json cambiaron. Devuelve { commit, deps }.
 */
export async function aplicar({
  appDir = ROOT,
  dataDir = path.join(appDir, 'data'),
  repo = REPO,
  fetchImpl = fetch,
  run = ejecutar,
  platform = process.platform,
  log = dbg,
} = {}) {
  const latest = await ultimoCommit({ repo, fetchImpl })
  const tmp = path.join(dataDir, '.update')
  const archivo = path.join(tmp, 'archive.tar.gz')
  fs.rmSync(tmp, { recursive: true, force: true })
  fs.mkdirSync(tmp, { recursive: true })
  try {
    log('ACTUALIZACIÓN: descargando', latest.commit)
    const res = await fetchImpl(`https://codeload.github.com/${repo}/tar.gz/${latest.commit}`)
    if (!res.ok) throw new Error(`No se pudo descargar la actualización (HTTP ${res.status})`)
    fs.writeFileSync(archivo, Buffer.from(await res.arrayBuffer()))

    const tar = await run('tar', ['-xzf', archivo, '-C', tmp])
    if (tar.code !== 0) throw new Error(`No se pudo extraer la actualización: ${tar.stderr || `código ${tar.code}`}`)

    const raices = fs.readdirSync(tmp, { withFileTypes: true }).filter((e) => e.isDirectory())
    if (raices.length !== 1) throw new Error('El paquete descargado no tiene la estructura esperada')
    const raiz = path.join(tmp, raices[0].name)

    const pkgAntes = leerTexto(path.join(appDir, 'package.json'))
    const lockAntes = leerTexto(path.join(appDir, 'package-lock.json'))

    // Overlay: archivos nuevos/actualizados, sin borrar los que ya no están.
    for (const entrada of fs.readdirSync(raiz)) {
      if (NO_COPIAR.has(entrada)) continue
      fs.cpSync(path.join(raiz, entrada), path.join(appDir, entrada), { recursive: true, force: true })
    }

    let deps = false
    const pkgDespues = leerTexto(path.join(appDir, 'package.json'))
    const lockDespues = leerTexto(path.join(appDir, 'package-lock.json'))
    if (pkgDespues !== pkgAntes || lockDespues !== lockAntes) {
      deps = true
      log('ACTUALIZACIÓN: dependencias cambiaron; npm install…')
      const npmArgs = ['--no-audit', '--no-fund']
      // En Windows npm es npm.cmd y Node no deja lanzar .cmd sin intérprete:
      // se usa cmd.exe /c con argumentos fijos (no hay datos del usuario).
      const npm = platform === 'win32'
        ? await run(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `npm.cmd install ${npmArgs.join(' ')}`], { cwd: appDir })
        : await run('npm', ['install', ...npmArgs], { cwd: appDir })
      if (npm.code !== 0) {
        throw new Error(`Se copió la actualización pero falló npm install: ${npm.stderr || `código ${npm.code}`}`)
      }
    }

    writeJsonAtomic(path.join(dataDir, 'update.json'), { commit: latest.commit, date: new Date().toISOString() })
    log('ACTUALIZACIÓN aplicada:', latest.commit)
    return { commit: latest.commit, deps }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

/** ¿La app corre bajo el supervisor que sabe reiniciarla? */
export function bajoServicio({
  platform = process.platform,
  env = process.env,
  taskExiste = () => spawnSync('schtasks', ['/Query', '/TN', 'whatsapp-doc-receiver'], { stdio: 'ignore', windowsHide: true }).status === 0,
} = {}) {
  if (platform === 'linux') return !!env.INVOCATION_ID
  if (platform === 'win32') return !!taskExiste()
  return false
}

/**
 * Sale con código 1 para que el supervisor reinicie el proceso:
 * systemd de usuario (Restart=on-failure, 5 s) o la Tarea programada de
 * Windows (RestartCount 999, 1 min). El retraso deja salir la respuesta HTTP.
 */
export function salirParaReiniciar({ delayMs = 800, exit = (c) => process.exit(c) } = {}) {
  setTimeout(() => exit(1), delayMs)
}
