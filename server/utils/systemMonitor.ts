import { EventEmitter } from 'node:events'
import os from 'node:os'
import type { SystemInfo, SystemSample } from '../../shared/types.ts'

/** Mide el consumo real de este proceso, que contiene a todos los bots. */
export class SystemMonitor extends EventEmitter<{ sample: [SystemSample] }> {
  private readonly startedAt = Date.now()
  private readonly cores = os.cpus().length
  private samples: SystemSample[] = []
  private last = process.cpuUsage()
  private lastAt = process.hrtime.bigint()
  private readonly timer: NodeJS.Timeout
  private readonly online: () => number

  constructor (online: () => number) {
    super()
    this.online = online
    this.timer = setInterval(() => this.take(), 2000)
    this.timer.unref()
  }

  private take () {
    const now = process.hrtime.bigint()
    const d = process.cpuUsage(this.last)
    const elapsedUs = Number(now - this.lastAt) / 1000
    this.last = process.cpuUsage()
    this.lastAt = now
    const m = process.memoryUsage()
    const sample = { ts: Date.now(), cpu: Math.round((d.user + d.system) / elapsedUs / this.cores * 1000) / 10, rss: m.rss, heap: m.heapUsed, online: this.online() }
    this.samples.push(sample)
    if (this.samples.length > 450) this.samples.shift()
    this.emit('sample', sample)
  }

  info (): SystemInfo { return { startedAt: this.startedAt, sample: this.samples.at(-1) ?? null, totalMemory: os.totalmem(), cpuCount: this.cores } }
  history () { return this.samples }
  close () { clearInterval(this.timer) }
}
