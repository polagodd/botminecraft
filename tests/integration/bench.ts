/** Mide RAM y CPU reales de la aplicación con bots conectados al servidor oficial 1.21.5. Uso: npm run bench */
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { BotView, SystemSample } from '../../shared/types.ts'
import { sleep, until } from './harness.ts'
import { freePort, McServer } from './mcServer.ts'

const STAGES = [0, 1, 5, 10, 20]
const dataDir = mkdtempSync(path.join(os.tmpdir(), 'mbm-bench-'))
const port = await freePort()
const mc = await McServer.launch('bench')
// Proceso separado: lo que se mide es solo la aplicación, sin esta prueba ni el servidor de Minecraft.
const app = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir }, stdio: 'ignore', windowsHide: true })
const api = async <T>(method: string, route: string, body?: object): Promise<T> => {
  const r = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) })
  if (!r.ok) throw new Error(`${route}: ${await r.text()}`)
  return await r.json() as T
}
/** Segundos de CPU según Windows: contrasta la medición propia de la aplicación. */
const osCpu = () => Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${app.pid}).TotalProcessorTime.TotalSeconds.ToString([Globalization.CultureInfo]::InvariantCulture)`], { encoding: 'utf8' }))
const rows: object[] = []
try {
  await until('aplicación', () => api('GET', '/api/health').catch(() => null))
  await api('PATCH', '/api/settings', { maxConcurrentBots: 50, connectSpacingMs: 250 })
  const ids: string[] = []
  for (const target of STAGES) {
    while (ids.length < target) {
      const username = `Bench_${ids.length + 1}`
      const b = await api<BotView>('POST', '/api/bots', { name: username, username, auth: 'offline', serverId: null, host: '127.0.0.1', port: mc.port, version: '1.21.5', group: null, autoStart: false })
      ids.push(b.id)
      await api('POST', `/api/bots/${b.id}/start`)
    }
    await until(`${target} bots en línea`, async () => { const { bots } = await api<{ bots: BotView[] }>('GET', '/api/bootstrap'); return bots.filter(b => b.live.status === 'online' && b.live.position).length === target }, 40_000)
    await sleep(3000)
    const cpu = osCpu(); const from = Date.now()
    await sleep(8200)
    const core = (osCpu() - cpu) / ((Date.now() - from) / 1000) * 100
    const s = (await api<SystemSample[]>('GET', '/api/system/history')).filter(x => x.ts > from)
    const avg = (f: (x: SystemSample) => number) => s.reduce((a, x) => a + f(x), 0) / s.length
    rows.push({ bots: target, 'RAM (MB)': Math.round(avg(x => x.rss) / 1048576), 'heap (MB)': Math.round(avg(x => x.heap) / 1048576), 'CPU app (% del total)': +avg(x => x.cpu).toFixed(2), 'CPU Windows (% de un núcleo)': +core.toFixed(1), muestras: s.length })
  }
  console.log(`${os.cpus()[0]!.model.trim()}, ${os.cpus().length} núcleos lógicos, ${Math.round(os.totalmem() / 2 ** 30)} GB, Node ${process.version}`)
  console.table(rows)
} finally {
  app.kill()
  await mc.stop()
  await sleep(500)
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10 })
}
