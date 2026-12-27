import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.server')

export function findJava (): string {
  const roots = [process.env.JAVA21, path.join(process.env.APPDATA ?? '', '.minecraft', 'runtime', 'java-runtime-delta', 'windows-x64', 'java-runtime-delta', 'bin', 'java.exe')]
  const adoptium = 'C:\\Program Files\\Eclipse Adoptium'
  if (existsSync(adoptium)) roots.push(...readdirSync(adoptium).filter(d => d.startsWith('jdk-21')).map(d => path.join(adoptium, d, 'bin', 'java.exe')))
  const found = roots.find(p => p && existsSync(p))
  if (!found) throw new Error('No se encontró Java 21. Definí JAVA21 con la ruta a java.exe.')
  return found
}

export const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = s.address() as net.AddressInfo; s.close(() => resolve(port)) })
})

/** Servidor oficial de Mojang 1.21.5, controlado por su consola. */
export class McServer {
  readonly port: number
  readonly output: string[] = []
  private proc: ChildProcessWithoutNullStreams | null = null
  private readonly dir: string
  private constructor (port: number, dir: string) { this.port = port; this.dir = dir }

  static async launch (name: string, props: Record<string, string> = {}) {
    const jar = path.join(SERVER_DIR, 'server.jar'); const eula = path.join(SERVER_DIR, 'eula.txt')
    if (!existsSync(jar) || !/eula=true/.test(existsSync(eula) ? readFileSync(eula, 'utf8') : '')) throw new Error('Falta el servidor de pruebas. Ejecutá: npm run test:server -- --accept-eula')
    const dir = path.join(SERVER_DIR, 'runs', name)
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
    const s = new McServer(await freePort(), dir)
    const all = { 'server-ip': '127.0.0.1', 'server-port': s.port, 'online-mode': 'false', 'level-type': 'minecraft\\:flat', 'spawn-protection': '0', 'spawn-monsters': 'false', 'generate-structures': 'false', 'view-distance': '4', 'simulation-distance': '4', 'max-players': '50', motd: 'Servidor de pruebas', 'sync-chunk-writes': 'false', 'enable-status': 'true', ...props }
    writeFileSync(path.join(dir, 'server.properties'), Object.entries(all).map(([k, v]) => `${k}=${v}`).join('\n'))
    await s.boot()
    s.command('gamerule doDaylightCycle false', 'time set day', 'gamerule doWeatherCycle false', 'gamerule spawnRadius 0', 'gamerule keepInventory true')
    return s
  }

  private async boot () {
    this.proc = spawn(findJava(), ['-Xmx768M', `-Djdk.net.unixdomain.tmpdir=${SERVER_DIR}`, '-jar', path.join(SERVER_DIR, 'server.jar'), '--nogui'], { cwd: this.dir, windowsHide: true })
    os.setPriority(this.proc.pid!, os.constants.priority.PRIORITY_BELOW_NORMAL)
    const add = (d: Buffer) => { for (const l of d.toString().split(/\r?\n/)) if (l) this.output.push(l) }
    this.proc.stdout.on('data', add); this.proc.stderr.on('data', add)
    await this.waitLog(/Done \(/, 120_000)
  }

  command (...cmds: string[]) { for (const c of cmds) this.proc!.stdin.write(`${c}\n`) }

  async waitLog (re: RegExp, ms = 10_000, from = 0) {
    const until = Date.now() + ms
    for (;;) {
      const line = this.output.slice(from).find(l => re.test(l))
      if (line) return line
      if (Date.now() > until || this.proc?.exitCode != null) throw new Error(`No apareció ${re} en el servidor:\n${this.output.slice(-15).join('\n')}`)
      await new Promise(r => setTimeout(r, 50))
    }
  }

  async stop () {
    const p = this.proc
    if (!p || p.exitCode !== null) return
    const closed = new Promise(r => p.once('exit', r))
    this.command('stop')
    const t = setTimeout(() => p.kill(), 15_000)
    await closed
    clearTimeout(t)
    this.proc = null
  }

  async restart () { await this.stop(); this.output.length = 0; await this.boot() }
}
