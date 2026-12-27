import type { Server as HttpServer } from 'node:http'
import { Server, type Socket } from 'socket.io'
import { controlSchema, lookSchema } from '../../shared/schemas.ts'
import type { BotEvent, ControlKey } from '../../shared/types.ts'
import { isTrustedRequest } from '../api/security.ts'
import type { BotManager } from '../bots/BotManager.ts'
import { inventoryView } from '../bots/inventory.ts'
import type { SettingsRepository } from '../db/repositories.ts'
import { errorText } from '../utils/errors.ts'
import type { SystemMonitor } from '../utils/systemMonitor.ts'

const STATE_MS = 200
const EVENTS_MS = 100

/** Agrupa cambios: por más que un bot genere cientos de eventos, el navegador recibe pocas actualizaciones por segundo. */
export function createGateway (http: HttpServer, manager: BotManager, settings: SettingsRepository, monitor: SystemMonitor, allowLan: boolean) {
  const io = new Server(http, {
    serveClient: false, maxHttpBufferSize: 64 * 1024,
    allowRequest: (req, cb) => cb(null, isTrustedRequest(req.headers, allowLan))
  })
  const dirty = new Set<string>(); const inventories = new Set<string>()
  const lastSent = new Map<string, string>()
  let events: BotEvent[] = []

  manager.on('change', id => dirty.add(id))
  manager.on('inventory', id => inventories.add(id))
  manager.on('list', () => { for (const b of manager.all()) dirty.add(b.id) })
  manager.on('removed', id => { dirty.delete(id); inventories.delete(id); lastSent.delete(id); io.emit('bot:removed', id) })
  manager.events.on('event', e => { events.push(e) })
  monitor.on('sample', s => { if (io.engine.clientsCount) io.emit('system', s) })

  const stateTimer = setInterval(() => {
    if (dirty.size) {
      const out = []
      for (const id of dirty) {
        if (!manager.has(id)) continue
        const view = manager.view(id); const json = JSON.stringify(view)
        if (lastSent.get(id) === json) continue
        lastSent.set(id, json)
        out.push(view)
      }
      dirty.clear()
      if (out.length) io.emit('bots', out)
    }
    for (const id of inventories) {
      const room = `bot:${id}`
      if (manager.has(id) && io.sockets.adapter.rooms.has(room)) io.to(room).emit('inventory', { botId: id, inventory: inventoryView(manager.get(id).bot) })
    }
    inventories.clear()
  }, STATE_MS)

  const eventTimer = setInterval(() => {
    if (!events.length) return
    const batch = events; events = []
    const byBot = Map.groupBy(batch, e => e.botId)
    for (const [id, list] of byBot) io.to(`bot:${id}`).emit('events', list)
    const activity = batch.filter(e => e.category !== 'chat' && e.category !== 'server' && e.category !== 'command')
    if (io.sockets.adapter.rooms.has('console')) io.to('console').emit('console', batch)
    if (activity.length) io.to('activity').emit('activity', activity)
  }, EVENTS_MS)

  io.on('connection', (socket: Socket) => {
    const held = new Set<string>()
    type Ack = (r: { ok: boolean; error?: string }) => void
    const guard = (ack: unknown, fn: () => void) => {
      const reply = typeof ack === 'function' ? ack as Ack : () => {}
      try { fn(); reply({ ok: true }) } catch (e) { reply({ ok: false, error: errorText(e) }) }
    }
    const release = () => { for (const id of held) if (manager.has(id)) manager.get(id).releaseControls(); held.clear() }

    socket.on('watch', (id: unknown) => { if (typeof id === 'string' && manager.has(id)) void socket.join(`bot:${id}`) })
    socket.on('unwatch', (id: unknown) => { if (typeof id === 'string') void socket.leave(`bot:${id}`) })
    socket.on('activity', (on: unknown) => { void (on ? socket.join('activity') : socket.leave('activity')) })
    socket.on('console', (on: unknown) => { void (on ? socket.join('console') : socket.leave('console')) })
    socket.on('control', (raw: unknown, ack: unknown) => guard(ack, () => {
      const c = controlSchema.parse(raw)
      manager.get(c.botId).setControl(c.key as ControlKey, c.state)
      if (c.state) held.add(c.botId)
    }))
    socket.on('control:keep', (id: unknown) => { if (typeof id === 'string' && held.has(id) && manager.has(id)) manager.get(id).keepControls() })
    socket.on('control:release', release)
    socket.on('look', (raw: unknown, ack: unknown) => guard(ack, () => { const l = lookSchema.parse(raw); manager.get(l.botId).look(l.dyaw, l.dpitch) }))
    socket.on('disconnect', release)
  })

  return {
    io,
    notify (topic: 'servers' | 'presets' | 'settings') {
      io.emit(topic, topic === 'servers' ? manager.servers.list() : topic === 'presets' ? manager.presets.list() : settings.get())
    },
    async close () { clearInterval(stateTimer); clearInterval(eventTimer); await io.close() }
  }
}
