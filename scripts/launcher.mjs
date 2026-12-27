/** Inicia o detiene la aplicación en segundo plano. Lo usan START.bat y STOP.bat. */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'))
const port = Number(process.env.PORT) || 3000
const dataDir = path.resolve(root, process.env.DATA_DIR || 'data')
const runtimeFile = path.join(dataDir, 'runtime.json')
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function health (p = port) {
  try {
    const r = await fetch(`http://127.0.0.1:${p}/api/health`, { signal: AbortSignal.timeout(1500) })
    const j = await r.json()
    return j.app === 'minecraft-bot-manager' ? j : null
  } catch { return null }
}
function openBrowser () {
  if (process.env.MBM_NO_BROWSER) return
  const url = `http://localhost:${port}`
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
}
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }

async function start () {
  if (await health()) { console.log('La aplicación ya está abierta.'); return openBrowser() }
  if (!existsSync(path.join(root, 'node_modules', 'mineflayer')) || !existsSync(path.join(root, 'dist', 'web', 'index.html'))) throw new Error('Falta completar la instalación. Abrí INSTALL.bat primero.')
  const logs = path.join(dataDir, 'logs')
  mkdirSync(logs, { recursive: true })
  const log = path.join(logs, 'app.log')
  if (existsSync(log) && statSync(log).size > 5 * 1024 * 1024) renameSync(log, path.join(logs, 'app.old.log'))
  const from = existsSync(log) ? statSync(log).size : 0
  const out = openSync(log, 'a')
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(root, 'server', 'index.ts')], { cwd: root, detached: true, windowsHide: true, stdio: ['ignore', out, out] })
  let exited = false
  child.on('exit', () => { exited = true })
  console.log('Iniciando Minecraft Bot Manager...')
  for (let i = 0; i < 120 && !exited; i++) {
    if (await health()) { child.unref(); console.log(`Listo: http://localhost:${port}`); return openBrowser() }
    await sleep(250)
  }
  if (!exited) child.kill()
  const tail = readFileSync(log).subarray(from).toString('utf8').trim().split('\n').slice(0, 6).join('\n')
  throw new Error(`No se pudo iniciar.\n${tail}\nDetalle completo: ${log}`)
}

async function stop () {
  let info = null
  try { info = JSON.parse(readFileSync(runtimeFile, 'utf8')) } catch { /* no hay una instancia registrada */ }
  const running = info && await health(info.port)
  // El PID de un archivo viejo puede pertenecer hoy a otro programa: solo se detiene si responde como esta aplicación.
  if (!running || running.pid !== info.pid) {
    if (info) rmSync(runtimeFile, { force: true })
    console.log('La aplicación no está abierta.')
    return
  }
  console.log('Desconectando los bots y cerrando...')
  await fetch(`http://127.0.0.1:${info.port}/api/shutdown`, { method: 'POST', headers: { 'x-shutdown-token': info.token } }).catch(() => {})
  for (let i = 0; i < 50 && alive(info.pid); i++) await sleep(200)
  if (alive(info.pid)) process.kill(info.pid)
  console.log('Aplicación detenida.')
}

try {
  if (process.argv[2] === 'start') await start()
  else if (process.argv[2] === 'stop') await stop()
  else throw new Error('Uso: launcher.mjs start|stop')
  process.exit(0)
} catch (e) { console.error(e.message); process.exit(1) }
