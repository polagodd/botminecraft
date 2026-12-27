import { EventEmitter } from 'node:events'
import type { BotEvent, EventCategory, EventLevel } from '../../shared/types.ts'
import type { Database, Row } from './database.ts'

const MAX_PER_SECOND = 100
const toEvent = (r: Row): BotEvent => ({ id: r.id, botId: r.bot_id, ts: r.ts, category: r.category, level: r.level, message: r.message, data: r.data ? JSON.parse(r.data) : null })

/** Historial de eventos: escritura por lotes, retención limitada por bot y emisión en vivo. */
export class EventStore extends EventEmitter<{ event: [BotEvent] }> {
  private readonly db: Database
  private readonly retention: () => number
  private nextId: number
  private pending: BotEvent[] = []
  private rate = new Map<string, { second: number; count: number }>()
  private timers: NodeJS.Timeout[]

  constructor (db: Database, retention: () => number) {
    super()
    this.db = db
    this.retention = retention
    this.nextId = (db.get('SELECT MAX(id) m FROM events')?.m ?? 0) + 1
    this.timers = [setInterval(() => this.flush(), 400), setInterval(() => this.prune(), 60_000)]
    for (const t of this.timers) t.unref()
  }

  append (botId: string, category: EventCategory, level: EventLevel, message: string, data: Record<string, unknown> | null = null) {
    const second = Math.floor(Date.now() / 1000)
    const r = this.rate.get(botId)
    if (r?.second === second) {
      if (++r.count === MAX_PER_SECOND) { category = 'error'; level = 'warn'; message = `Más de ${MAX_PER_SECOND} mensajes por segundo: se omiten los siguientes de este segundo`; data = null } else if (r.count > MAX_PER_SECOND) return
    } else this.rate.set(botId, { second, count: 1 })
    const e: BotEvent = { id: this.nextId++, botId, ts: Date.now(), category, level, message: message.slice(0, 2000), data }
    this.pending.push(e)
    this.emit('event', e)
  }

  flush () {
    if (!this.pending.length) return
    const batch = this.pending
    this.pending = []
    this.db.transaction(() => {
      // El bot puede haberse eliminado entre el evento y el guardado.
      for (const e of batch) {
        this.db.run('INSERT INTO events SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM bots WHERE id=?)', e.id, e.botId, e.ts, e.category, e.level, e.message, e.data ? JSON.stringify(e.data) : null, e.botId)
      }
    })
  }

  prune () {
    this.flush()
    for (const { id } of this.db.all('SELECT id FROM bots')) {
      this.db.run('DELETE FROM events WHERE bot_id=? AND id <= (SELECT id FROM events WHERE bot_id=? ORDER BY id DESC LIMIT 1 OFFSET ?)', id, id, this.retention())
    }
  }

  query (q: { botId?: string; bots?: string[]; before?: number; category?: string[]; search?: string; limit: number }): { events: BotEvent[]; hasMore: boolean } {
    this.flush()
    const where: string[] = []; const params: unknown[] = []
    if (q.botId) { where.push('bot_id=?'); params.push(q.botId) }
    if (q.bots) { where.push(`bot_id IN (${q.bots.map(() => '?').join(',')})`); params.push(...q.bots) }
    if (q.before) { where.push('id<?'); params.push(q.before) }
    if (q.category?.length) { where.push(`category IN (${q.category.map(() => '?').join(',')})`); params.push(...q.category) }
    if (q.search) { where.push("message LIKE ? ESCAPE '\\'"); params.push(`%${q.search.replace(/[\\%_]/g, '\\$&')}%`) }
    const rows = this.db.all(`SELECT * FROM events ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`, ...params, q.limit + 1)
    return { events: rows.slice(0, q.limit).map(toEvent).reverse(), hasMore: rows.length > q.limit }
  }

  clear (botId: string) { this.flush(); this.db.run('DELETE FROM events WHERE bot_id=?', botId) }
  forget (botId: string) { this.rate.delete(botId) }
  close () { for (const t of this.timers) clearInterval(t); this.flush() }
}
