import { createReadStream } from 'node:fs'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  recordingSchema, actionSchema, botCreateSchema, botInputSchema, bulkSchema, eventsQuerySchema, groupActionSchema, groupPluginSchema, groupPresetSchema, groupSequenceSchema, groupTargetsSchema, pingSchema, pluginPatchSchema,
  presetImportSchema, presetInputSchema, serverInputSchema, settingsPatchSchema
} from '../../shared/schemas.ts'
import { runSequenceSchema, sequenceInputSchema } from '../../shared/sequences.ts'
import { API_REVISION } from '../../shared/types.ts'
import type { AppSettings, BotEvent, Bootstrap, Preset, ServerStatus } from '../../shared/types.ts'
import type { BotManager } from '../bots/BotManager.ts'
import { listEntities } from '../bots/entities.ts'
import { inventoryView } from '../bots/inventory.ts'
import { queryServer } from '../bots/serverStatus.ts'
import { SUPPORTED_VERSIONS } from '../bots/versions.ts'
import { requireBot, scanWorld } from '../bots/world.ts'
import type { SettingsRepository } from '../db/repositories.ts'
import { AppError, errorText, notFound } from '../utils/errors.ts'
import { findTexture } from '../utils/assets.ts'
import { logger } from '../utils/logger.ts'
import { headTextureFile, skinFor } from '../utils/skins.ts'
import type { SystemMonitor } from '../utils/systemMonitor.ts'

export interface ApiDeps {
  manager: BotManager; settings: SettingsRepository; monitor: SystemMonitor; dataDir: string
  notify: (topic: 'servers' | 'presets' | 'settings') => void
  shutdown: { token: string; run: () => void }
}

const idParam = z.object({ id: z.string().max(64) })
const rangeQuery = z.object({ range: z.enum(['hour', 'day', 'week']).default('hour') })

export function registerRoutes (app: FastifyInstance, d: ApiDeps) {
  const { manager, settings, monitor } = d
  const id = (req: { params: unknown }) => idParam.parse(req.params).id

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof z.ZodError) {
      const issue = err.issues[0]
      return reply.code(400).send({ error: issue?.message ?? 'Datos inválidos', fields: Object.fromEntries(err.issues.map(i => [i.path.join('.'), i.message])) })
    }
    const status = err instanceof AppError ? err.status : typeof err.statusCode === 'number' ? err.statusCode : 500
    if (status >= 500) logger.error(`${req.method} ${req.url}`, err)
    return reply.code(status).send({ error: status >= 500 && !(err instanceof AppError) ? 'Error interno. El detalle quedó en data/logs/app.log.' : errorText(err) })
  })

  app.get('/api/bootstrap', async (): Promise<Bootstrap> => ({
    revision: API_REVISION, bots: manager.views(), servers: manager.servers.list(), presets: manager.presets.list(), settings: settings.get(), versions: SUPPORTED_VERSIONS, system: monitor.info()
  }))
  app.get('/api/health', async () => ({ app: 'minecraft-bot-manager', pid: process.pid }))
  app.get('/api/system/history', async () => monitor.history())

  // ── Bots ──
  app.post('/api/bots', async (req, reply) => {
    const { presetId, ...input } = botCreateSchema.parse(req.body)
    return reply.code(201).send(manager.create(input, presetId))
  })
  app.post('/api/bots/bulk', async req => { const b = bulkSchema.parse(req.body); return manager.bulk(b.ids, b.action) })
  // ── Control general ──
  app.post('/api/group/action', async req => { const b = groupActionSchema.parse(req.body); return manager.groupAction(b.ids, b.leader, b.action) })
  app.post('/api/group/sequence', async req => { const b = groupSequenceSchema.parse(req.body); return manager.groupSequence(b.ids, 'sequenceId' in b.run ? b.run.sequenceId : b.run) })
  app.post('/api/group/sequence/stop', async req => manager.groupStopSequence(groupTargetsSchema.parse(req.body).ids))
  app.patch('/api/group/plugins/:id', async req => { const b = groupPluginSchema.parse(req.body); return manager.groupPlugin(b.ids, id(req), b.patch) })
  app.post('/api/group/preset', async req => { const b = groupPresetSchema.parse(req.body); return manager.groupPreset(b.ids, b.presetId) })

  app.get('/api/bots/:id', async req => manager.view(id(req)))
  app.put('/api/bots/:id', async req => manager.update(id(req), botInputSchema.parse(req.body)))
  app.delete('/api/bots/:id', async (req, reply) => { await manager.remove(id(req)); return reply.code(204).send() })
  app.post('/api/bots/:id/duplicate', async (req, reply) => reply.code(201).send(manager.duplicate(id(req))))
  app.post('/api/bots/:id/start', async req => { manager.start(id(req)); return manager.view(id(req)) })
  app.post('/api/bots/:id/stop', async req => { await manager.stop(id(req)); return manager.view(id(req)) })
  app.post('/api/bots/:id/restart', async req => { await manager.restart(id(req)); return manager.view(id(req)) })
  app.post('/api/bots/:id/action', async req => manager.get(id(req)).perform(actionSchema.parse(req.body)))
  app.get('/api/bots/:id/inventory', async req => inventoryView(manager.get(id(req)).bot))
  app.get('/api/bots/:id/world', async req => scanWorld(requireBot(manager.get(id(req)).bot)))
  app.get('/api/bots/:id/entities', async req => listEntities(requireBot(manager.get(id(req)).bot)))
  app.post('/api/bots/:id/sequence', async req => {
    const b = runSequenceSchema.parse(req.body)
    manager.get(id(req)).playSequence('sequenceId' in b ? b.sequenceId : b)
    return manager.view(id(req))
  })
  app.delete('/api/bots/:id/sequence', async req => { manager.get(id(req)).stopSequence(); return manager.view(id(req)) })
  app.post('/api/bots/:id/recording', async req => { manager.get(id(req)).controlRecording(recordingSchema.parse(req.body).op); return manager.view(id(req)) })
  app.post('/api/bots/:id/microsoft/signout', async req => {
    const b = manager.get(id(req))
    if (b.active) throw new AppError(409, 'Detené el bot antes de cerrar la sesión')
    manager.auth.signOut(b.id)
    manager.bots.setProfile(b.id, null, null)
    b.updateRecord(manager.bots.get(b.id)!)
    return manager.view(b.id)
  })
  app.get('/api/bots/:id/skin.png', async (req, reply) => {
    const png = await skinFor(manager.get(id(req)).record, d.dataDir)
    if (!png) throw notFound('La skin')
    return reply.type('image/png').header('Cache-Control', 'private, max-age=3600').send(png)
  })

  // ── Plugins ──
  app.get('/api/bots/:id/plugins', async req => manager.pluginConfig(id(req)))
  app.patch('/api/bots/:id/plugins/:pluginId', async req => {
    const p = z.object({ id: z.string(), pluginId: z.string().max(64) }).parse(req.params)
    return manager.patchPlugin(p.id, p.pluginId, pluginPatchSchema.parse(req.body))
  })
  app.post('/api/bots/:id/preset', async req => manager.applyPreset(id(req), z.object({ presetId: z.string().max(64) }).parse(req.body).presetId))

  // ── Eventos y estadísticas ──
  app.get('/api/events', async req => manager.events.query(eventsQuerySchema.parse(req.query)))
  app.get('/api/bots/:id/events', async req => manager.events.query({ ...eventsQuerySchema.parse(req.query), botId: manager.get(id(req)).id }))
  app.delete('/api/bots/:id/events', async (req, reply) => { manager.events.clear(manager.get(id(req)).id); return reply.code(204).send() })
  app.get('/api/bots/:id/events/export', async (req, reply) => {
    const q = eventsQuerySchema.extend({ format: z.enum(['txt', 'json']).default('txt') }).parse(req.query)
    const bot = manager.get(id(req))
    const all: BotEvent[] = []
    let before: number | undefined
    for (;;) {
      const page = manager.events.query({ botId: bot.id, category: q.category, search: q.search, before, limit: 500 })
      all.unshift(...page.events)
      if (!page.hasMore) break
      before = page.events[0]!.id
    }
    const file = `${bot.record.username.replace(/[^\w-]/g, '_')}-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}`
    reply.header('Content-Disposition', `attachment; filename="${file}.${q.format}"`)
    if (q.format === 'json') return reply.type('application/json').send(JSON.stringify(all, null, 2))
    return reply.type('text/plain; charset=utf-8').send(all.map(e => `${new Date(e.ts).toISOString()} [${e.category}] ${e.message}`).join('\r\n'))
  })
  app.get('/api/bots/:id/stats', async req => manager.stats.series(rangeQuery.parse(req.query).range, manager.get(id(req)).id))
  app.get('/api/stats', async req => manager.stats.series(rangeQuery.parse(req.query).range))

  // ── Servidores ──
  const statusCache = new Map<string, { at: number; value: Promise<ServerStatus> }>()
  const status = (host: string, port: number, version: string, fresh = false) => {
    const key = `${host}:${port}:${version}`
    const hit = statusCache.get(key)
    if (hit && !fresh && Date.now() - hit.at < 15_000) return hit.value
    for (const [k, v] of statusCache) if (Date.now() - v.at > 60_000) statusCache.delete(k)
    const value = queryServer(host, port, version)
    statusCache.set(key, { at: Date.now(), value })
    return value
  }
  const server = (i: string) => { const s = manager.servers.get(i); if (!s) throw notFound('Ese servidor'); return s }
  /** Los bots enlazados muestran la dirección del perfil: avisarles del cambio. */
  const refreshLinked = () => { for (const b of manager.all()) b.updateRecord(manager.bots.get(b.id)!) }
  app.get('/api/servers/:id/status', async req => { const s = server(id(req)); return status(s.host, s.port, s.version, 'fresh' in (req.query as object)) })
  app.post('/api/ping', async req => { const p = pingSchema.parse(req.body); return status(p.host, p.port, p.version, true) })
  app.post('/api/servers', async (req, reply) => { const s = manager.servers.create(serverInputSchema.parse(req.body)); d.notify('servers'); return reply.code(201).send(s) })
  app.put('/api/servers/:id', async req => { server(id(req)); const s = manager.servers.update(id(req), serverInputSchema.parse(req.body)); refreshLinked(); d.notify('servers'); return s })
  app.delete('/api/servers/:id', async (req, reply) => { server(id(req)); manager.servers.delete(id(req)); refreshLinked(); d.notify('servers'); return reply.code(204).send() })

  // ── Presets ──
  const preset = (i: string): Preset => { const p = manager.presets.get(i); if (!p) throw notFound('Ese preset'); return p }
  app.post('/api/presets', async (req, reply) => { const p = manager.presets.create(presetInputSchema.parse(req.body)); d.notify('presets'); return reply.code(201).send(p) })
  app.post('/api/presets/from-bot/:id', async (req, reply) => {
    const b = z.object({ name: z.string().trim().min(1, 'Ingresá un nombre').max(48) }).parse(req.body)
    const p = manager.presets.create({ name: b.name, description: `Creado desde ${manager.get(id(req)).record.name}`, icon: 'Blocks', plugins: manager.bots.plugins(id(req)) })
    d.notify('presets')
    return reply.code(201).send(p)
  })
  app.post('/api/presets/import', async (req, reply) => { const p = manager.presets.create(presetImportSchema.parse(req.body).preset); d.notify('presets'); return reply.code(201).send(p) })
  app.put('/api/presets/:id', async req => {
    if (preset(id(req)).readonly) throw new AppError(409, 'Los presets de fábrica no se editan. Duplicalo para modificarlo.')
    const p = manager.presets.update(id(req), presetInputSchema.parse(req.body)); d.notify('presets'); return p
  })
  app.post('/api/presets/:id/duplicate', async (req, reply) => { const p = preset(id(req)); const n = manager.presets.create({ ...p, name: `${p.name.slice(0, 40)} (copia)` }); d.notify('presets'); return reply.code(201).send(n) })
  app.get('/api/presets/:id/export', async (req, reply) => {
    const p = preset(id(req))
    reply.header('Content-Disposition', `attachment; filename="preset-${p.name.replace(/[^\w-]/g, '_')}.json"`)
    return reply.type('application/json').send(JSON.stringify({ format: 'mbm-preset', version: 1, preset: { name: p.name, description: p.description, icon: p.icon, plugins: p.plugins } }, null, 2))
  })
  app.delete('/api/presets/:id', async (req, reply) => {
    if (preset(id(req)).builtin) throw new AppError(409, 'Los presets de fábrica no se eliminan')
    manager.presets.delete(id(req)); d.notify('presets'); return reply.code(204).send()
  })

  // ── Secuencias ──
  const sequence = (i: string) => { const x = manager.sequences.get(i); if (!x) throw notFound('Esa secuencia'); return x }
  app.get('/api/sequences', async () => manager.sequences.list())
  app.post('/api/sequences', async (req, reply) => reply.code(201).send(manager.sequences.create(sequenceInputSchema.parse(req.body))))
  app.put('/api/sequences/:id', async req => { sequence(id(req)); return manager.sequences.update(id(req), sequenceInputSchema.parse(req.body)) })
  app.delete('/api/sequences/:id', async (req, reply) => { manager.sequences.delete(sequence(id(req)).id); return reply.code(204).send() })

  // ── Preferencias y sistema ──
  app.patch('/api/settings', async req => { const s = settings.patch(settingsPatchSchema.parse(req.body) as Partial<AppSettings>); d.notify('settings'); return s })
  app.post('/api/shutdown', async (req, reply) => {
    if (req.headers['x-shutdown-token'] !== d.shutdown.token) throw new AppError(403, 'Token inválido')
    reply.raw.once('finish', d.shutdown.run)
    return { ok: true }
  })

  app.get('/api/heads/:hash.png', async (req, reply) => {
    const { hash } = z.object({ hash: z.string().regex(/^[0-9a-f]{20,80}$/) }).parse(req.params)
    const png = await headTextureFile(hash, d.dataDir)
    if (!png) return reply.code(404).send({ error: 'Sin textura' })
    return reply.type('image/png').header('Cache-Control', 'private, max-age=604800').send(png)
  })
  app.get('/api/textures/:version/:kind/:name', async (req, reply) => {
    const p = z.object({ version: z.string().regex(/^\d+\.\d+(\.\d+)?$/), kind: z.enum(['item', 'block', 'entity']), name: z.string().regex(/^[a-z0-9_]{1,80}\.png$/) }).parse(req.params)
    const file = await findTexture(p.version, p.kind, p.name.slice(0, -4))
    reply.header('Cache-Control', 'public, max-age=86400')
    if (!file) return reply.code(404).send({ error: 'Sin textura' })
    return reply.type('image/png').send(createReadStream(file))
  })
}
