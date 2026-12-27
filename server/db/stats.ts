import type { BotStats, StatsBucket } from '../../shared/types.ts'
import type { Database } from './database.ts'

const COLUMNS = { deaths: 'deaths', respawns: 'respawns', uptimeMs: 'uptime_ms', disconnects: 'disconnects', reconnects: 'reconnects', sessions: 'sessions', errors: 'errors', distance: 'distance' } as const
type Counter = keyof typeof COLUMNS
const KEYS = Object.keys(COLUMNS) as Counter[]
const HOUR = 3_600_000
const zero = () => Object.fromEntries(KEYS.map(k => [k, 0])) as Record<Counter, number>
export type StatsRange = 'hour' | 'day' | 'week'

export class StatsStore {
  private readonly db: Database
  private totals = new Map<string, BotStats>()
  private pending = new Map<string, { botId: string; hour: number; delta: Record<Counter, number> }>()
  private timer: NodeJS.Timeout

  constructor (db: Database) {
    this.db = db
    this.timer = setInterval(() => this.flush(), 5000)
    this.timer.unref()
  }

  get (botId: string): BotStats {
    let s = this.totals.get(botId)
    if (!s) {
      const r = this.db.get('SELECT * FROM stats WHERE bot_id=?', botId)
      s = { ...zero(), lastConnectedAt: r?.last_connected_at ?? null }
      if (r) for (const k of KEYS) s[k] = r[COLUMNS[k]]
      this.totals.set(botId, s)
    }
    return s
  }

  add (botId: string, delta: Partial<Record<Counter, number>>) {
    const total = this.get(botId)
    const hour = Math.floor(Date.now() / HOUR) * HOUR
    const key = `${botId}:${hour}`
    let p = this.pending.get(key)
    if (!p) this.pending.set(key, p = { botId, hour, delta: zero() })
    for (const [k, v] of Object.entries(delta) as [Counter, number][]) { total[k] += v; p.delta[k] += v }
  }

  connected (botId: string) {
    const at = Date.now()
    this.get(botId).lastConnectedAt = at
    this.db.run('UPDATE stats SET last_connected_at=? WHERE bot_id=?', at, botId)
    this.add(botId, { sessions: 1 })
  }

  flush () {
    if (!this.pending.size) return
    const batch = [...this.pending.values()]
    this.pending.clear()
    const cols = KEYS.map(k => COLUMNS[k])
    const inc = cols.map(c => `${c}=${c}+?`).join(',')
    this.db.transaction(() => {
      for (const { botId, hour, delta } of batch) {
        const values = KEYS.map(k => k === 'distance' ? delta[k] : Math.round(delta[k]))
        this.db.run(`INSERT INTO stats_hourly (bot_id,hour) SELECT ?,? WHERE EXISTS (SELECT 1 FROM bots WHERE id=?) ON CONFLICT DO NOTHING`, botId, hour, botId)
        this.db.run(`UPDATE stats_hourly SET ${inc} WHERE bot_id=? AND hour=?`, ...values, botId, hour)
        this.db.run(`UPDATE stats SET ${inc} WHERE bot_id=?`, ...values, botId)
      }
    })
  }

  /** 24 horas, 14 días o 12 semanas, en hora local e incluyendo períodos sin actividad. */
  series (range: StatsRange, botId?: string, now = new Date()): StatsBucket[] {
    this.flush()
    const count = { hour: 24, day: 14, week: 12 }[range]
    const starts: number[] = []
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now)
      if (range === 'hour') { d.setMinutes(0, 0, 0); d.setTime(d.getTime() - i * HOUR) } else {
        d.setHours(0, 0, 0, 0)
        if (range === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - i * 7)
        else d.setDate(d.getDate() - i)
      }
      starts.push(d.getTime())
    }
    const buckets = starts.map(start => ({ start, ...zero() }))
    const rows = botId
      ? this.db.all('SELECT * FROM stats_hourly WHERE hour>=? AND bot_id=?', starts[0]! - HOUR, botId)
      : this.db.all('SELECT * FROM stats_hourly WHERE hour>=?', starts[0]! - HOUR)
    for (const r of rows) {
      const i = starts.findLastIndex(s => r.hour >= s)
      if (i >= 0) for (const k of KEYS) buckets[i]![k] += r[COLUMNS[k]]
    }
    return buckets
  }

  forget (botId: string) { this.totals.delete(botId); for (const [k, p] of this.pending) if (p.botId === botId) this.pending.delete(k) }
  close () { clearInterval(this.timer); this.flush() }
}
