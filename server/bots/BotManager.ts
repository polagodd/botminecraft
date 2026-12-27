import { EventEmitter } from 'node:events'
import type { BotAction, BotInput } from '../../shared/schemas.ts'
import type { Step } from '../../shared/sequences.ts'
import { PLUGIN_DEFINITIONS, SECRET_MASK, getPluginDefinition, normalizePluginMap, pluginConfigSchema } from '../../shared/plugins.ts'
import type { ActionResult, BotRecord, BotView, GroupResult, PluginConfigMap } from '../../shared/types.ts'
import { MicrosoftAuth } from '../auth/microsoft.ts'
import type { Database } from '../db/database.ts'
import { EventStore } from '../db/events.ts'
import { BotRepository, PresetRepository, SequenceRepository, ServerRepository, maskSecrets, type SettingsRepository } from '../db/repositories.ts'
import { StatsStore } from '../db/stats.ts'
import type { Vault } from '../security/vault.ts'
import { AppError, errorText, notFound } from '../utils/errors.ts'
import { logger } from '../utils/logger.ts'
import { portableSteps } from './ActionRecorder.ts'
import { BotInstance, type BotTarget } from './BotInstance.ts'
import { requireBot } from './world.ts'
import { ConnectionGate } from './connectionGate.ts'

/** Dependen de un menú o de una entidad, que cada bot ve con números propios. */
const MIRRORED = new Set<BotAction['type']>(['clickWindow', 'useHotbar', 'walkToEntity', 'lookAtEntity', 'interactEntity'])

export interface BulkResult { id: string; ok: boolean; error: string | null }
interface ManagerEvents { change: [string]; inventory: [string]; removed: [string]; list: [] }

export class BotManager extends EventEmitter<ManagerEvents> {
  readonly events: EventStore
  readonly stats: StatsStore
  readonly auth: MicrosoftAuth
  readonly bots: BotRepository
  readonly servers: ServerRepository
  readonly presets: PresetRepository
  readonly sequences: SequenceRepository
  private readonly settings: SettingsRepository
  private readonly instances = new Map<string, BotInstance>()
  private readonly gate: ConnectionGate

  constructor (db: Database, vault: Vault, settings: SettingsRepository) {
    super()
    this.settings = settings
    this.events = new EventStore(db, () => settings.get().eventRetention)
    this.stats = new StatsStore(db)
    this.auth = new MicrosoftAuth(db, vault)
    this.bots = new BotRepository(db, vault)
    this.servers = new ServerRepository(db)
    this.presets = new PresetRepository(db)
    this.sequences = new SequenceRepository(db)
    this.gate = new ConnectionGate(() => settings.get().connectSpacingMs)
    for (const r of this.bots.list()) this.attach(r)
  }

  private attach (record: BotRecord) {
    const instance = new BotInstance(record, this.bots.plugins(record.id), {
      auth: this.auth, events: this.events, stats: this.stats, gate: this.gate,
      viewDistance: () => this.settings.get().viewDistance,
      target: r => this.target(r),
      sequence: id => this.sequences.get(id),
      onProfile: (id, p) => {
        this.bots.setProfile(id, p.name, p.id)
        this.instances.get(id)?.updateRecord(this.bots.get(id)!)
      }
    })
    instance.on('change', () => this.emit('change', record.id))
    instance.on('inventory', () => this.emit('inventory', record.id))
    this.instances.set(record.id, instance)
    return instance
  }

  get (id: string): BotInstance {
    const i = this.instances.get(id)
    if (!i) throw notFound('Ese bot')
    return i
  }

  has (id: string) { return this.instances.has(id) }
  all () { return [...this.instances.values()] }

  target (r: BotRecord): BotTarget {
    const s = r.serverId ? this.servers.get(r.serverId) : null
    return s ? { host: s.host, port: s.port, version: s.version, serverName: s.name } : { host: r.host, port: r.port, version: r.version, serverName: null }
  }

  view (id: string): BotView {
    const i = this.get(id)
    return { ...i.record, target: this.target(i.record), live: i.live() }
  }

  views () { return this.all().map(i => this.view(i.id)) }

  // ── Administración ──

  private checkServer (input: BotInput) {
    if (input.serverId && !this.servers.get(input.serverId)) throw new AppError(400, 'El perfil de servidor elegido ya no existe')
  }

  create (input: BotInput, presetId: string | null = null): BotView {
    this.checkServer(input)
    const preset = presetId ? this.presets.get(presetId) : null
    if (presetId && !preset) throw new AppError(400, 'El preset elegido ya no existe')
    const plugins = structuredClone(preset?.plugins ?? normalizePluginMap())
    const login = input.serverLogin
    if (login) {
      const entry = plugins['server-login']!
      entry.enabled = login.enabled
      entry.config.password = login.password
    }
    const record = this.bots.create(input, plugins)
    this.attach(record)
    this.emit('list')
    return this.view(record.id)
  }

  update (id: string, input: BotInput): BotView {
    const i = this.get(id)
    this.checkServer(input)
    const old = i.record
    const accountChanged = old.auth !== input.auth || (input.auth === 'microsoft' && old.username !== input.username)
    if (i.active && accountChanged) throw new AppError(409, 'Detené el bot antes de cambiar la cuenta')
    if (accountChanged) { this.auth.signOut(id); this.bots.setProfile(id, null, null) }
    i.updateRecord(this.bots.update(id, input)!)
    if (input.serverLogin) this.patchPlugin(id, 'server-login', { enabled: input.serverLogin.enabled, config: { password: input.serverLogin.password } })
    return this.view(id)
  }

  duplicate (id: string): BotView {
    const { record } = this.get(id)
    const names = new Set(this.all().map(b => b.record.username.toLowerCase()))
    let username = record.username
    for (let n = 2; names.has(username.toLowerCase()); n++) {
      const suffix = `_${n}`
      username = record.username.replace(/_\d+$/, '').slice(0, (record.auth === 'offline' ? 16 : 64) - suffix.length) + suffix
    }
    const copy = this.bots.create({ ...record, name: `${record.name.slice(0, 40)} (copia)`, username, autoStart: false }, this.bots.plugins(id))
    this.attach(copy)
    this.emit('list')
    return this.view(copy.id)
  }

  async remove (id: string) {
    const i = this.get(id)
    await i.stop('Eliminado')
    this.instances.delete(id)
    i.removeAllListeners()
    this.auth.signOut(id)
    this.stats.forget(id)
    this.bots.delete(id)
    this.events.forget(id)
    this.emit('removed', id)
  }

  // ── Ejecución ──

  start (id: string) {
    const i = this.get(id)
    const limit = this.settings.get().maxConcurrentBots
    if (!i.active && this.all().filter(b => b.active).length >= limit) {
      throw new AppError(409, `Límite de ${limit} bots simultáneos alcanzado. Podés cambiarlo en Settings.`)
    }
    const key = (b: BotInstance) => { const t = this.target(b.record); return `${b.record.auth}:${b.record.username.toLowerCase()}@${t.host.toLowerCase()}:${t.port}` }
    const twin = this.all().find(b => b !== i && b.active && key(b) === key(i))
    if (twin) throw new AppError(409, `${twin.record.name} ya está conectado a ese servidor con el mismo usuario`)
    i.start()
  }

  async stop (id: string) { await this.get(id).stop() }
  async restart (id: string) { const i = this.get(id); if (i.active) await i.restart(); else this.start(id) }

  async bulk (ids: 'all' | string[], action: 'start' | 'stop' | 'restart' | 'delete'): Promise<BulkResult[]> {
    let list = ids === 'all' ? this.all().map(b => b.id) : [...new Set(ids)]
    // Sobre «todos», lo que ya está en el estado pedido no es un error.
    if (ids === 'all' && action === 'start') list = list.filter(id => !this.get(id).active)
    if (ids === 'all' && action !== 'start') list = list.filter(id => this.get(id).active || action === 'delete')
    const run = async (id: string): Promise<BulkResult> => {
      try {
        if (action === 'delete') await this.remove(id)
        else await this[action](id)
        return { id, ok: true, error: null }
      } catch (e) { return { id, ok: false, error: errorText(e) } }
    }
    if (action !== 'start') return Promise.all(list.map(run))
    const out: BulkResult[] = []
    for (const id of list) out.push(await run(id))
    return out
  }

  private async each (ids: 'all' | string[], fn: (b: BotInstance) => ActionResult | Promise<ActionResult>): Promise<GroupResult[]> {
    const list = ids === 'all' ? this.all() : [...new Set(ids)].flatMap(id => this.instances.get(id) ?? [])
    return Promise.all(list.map(async b => {
      try { return { id: b.id, ...await fn(b) } } catch (e) { return { id: b.id, outcome: 'rejected' as const, message: errorText(e) } }
    }))
  }

  /** Repite una acción en todos los bots conectados de la lista. */
  async groupAction (ids: 'all' | string[], leaderId: string, action: BotAction): Promise<GroupResult[]> {
    const online = (ids === 'all' ? this.all().map(b => b.id) : ids).filter(id => this.instances.get(id)?.currentStatus === 'online')
    if (!online.length) throw new AppError(409, 'Ninguno de los bots elegidos está conectado')
    if (action.type === 'respawn') {
      const dead = online.filter(id => !this.get(id).live().alive)
      if (!dead.length) throw new AppError(409, 'Ninguno de los bots elegidos está muerto')
      return this.each(dead, b => b.perform(action))
    }
    if (!MIRRORED.has(action.type)) return this.each(online, b => b.perform(action))
    const steps = portableSteps(requireBot(this.get(leaderId).bot), action)
    if (!steps.length) throw new AppError(409, action.type === 'clickWindow' ? 'Ese menú ya se cerró' : 'Esa entidad ya no está cerca')
    return this.each(online, b => b.id === leaderId ? b.perform(action) : b.follow(steps))
  }

  groupSequence (ids: 'all' | string[], run: string | { name: string; steps: Step[] }) {
    return this.each(ids, b => { b.playSequence(run); return { outcome: 'accepted', message: 'Secuencia iniciada' } })
  }

  groupStopSequence (ids: 'all' | string[]) { return this.each(ids, b => { b.stopSequence(); return { outcome: 'accepted', message: 'Secuencia detenida' } }) }

  groupPlugin (ids: 'all' | string[], pluginId: string, patch: { enabled?: boolean; config?: Record<string, unknown> }) {
    return this.each(ids, b => { this.patchPlugin(b.id, pluginId, patch); return { outcome: 'accepted', message: 'Configuración guardada' } })
  }

  groupPreset (ids: 'all' | string[], presetId: string) {
    return this.each(ids, b => { this.applyPreset(b.id, presetId); return { outcome: 'accepted', message: 'Preset aplicado' } })
  }

  autoStart () {
    for (const b of this.all()) {
      if (!b.record.autoStart) continue
      try { this.start(b.id) } catch (e) { b.log('error', 'warn', `Inicio automático omitido: ${errorText(e)}`) }
    }
  }

  // ── Plugins ──

  pluginConfig (id: string): PluginConfigMap { this.get(id); return maskSecrets(this.bots.plugins(id)) }

  patchPlugin (id: string, pluginId: string, patch: { enabled?: boolean; config?: Record<string, unknown> }): PluginConfigMap {
    const instance = this.get(id)
    const def = getPluginDefinition(pluginId)
    if (!def) throw notFound('Ese plugin')
    const all = this.bots.plugins(id)
    const entry = all[pluginId]!
    if (patch.config) {
      const next = { ...entry.config, ...patch.config }
      for (const f of def.fields) if (f.type === 'secret' && next[f.key] === SECRET_MASK) next[f.key] = entry.config[f.key]
      const parsed = pluginConfigSchema(def).safeParse(next)
      if (!parsed.success) {
        const issue = parsed.error.issues[0]!
        const label = def.fields.find(f => f.key === issue.path[0])?.label
        throw new AppError(400, `${label ?? 'Configuración'}: ${issue.message}`)
      }
      entry.config = parsed.data as Record<string, unknown>
    }
    if (patch.enabled !== undefined && patch.enabled !== entry.enabled) {
      entry.enabled = patch.enabled
      instance.log('plugin', 'info', `${def.name} ${patch.enabled ? 'activado' : 'desactivado'}`, { plugin: pluginId })
    }
    this.bots.savePlugins(id, all)
    instance.updatePlugins(all)
    return maskSecrets(all)
  }

  applyPreset (id: string, presetId: string): PluginConfigMap {
    const instance = this.get(id)
    const preset = this.presets.get(presetId)
    if (!preset) throw notFound('Ese preset')
    const current = this.bots.plugins(id)
    const next = structuredClone(preset.plugins)
    // Los presets no guardan credenciales: conservar las del bot.
    for (const def of PLUGIN_DEFINITIONS) for (const f of def.fields) if (f.type === 'secret') next[def.id]!.config[f.key] = current[def.id]!.config[f.key]
    // Tampoco apagan el login ni la entrada automática: son propios del servidor donde juega.
    for (const p of ['server-login', 'server-selector']) if (!preset.plugins[p]?.enabled) next[p] = current[p]!
    this.bots.savePlugins(id, next)
    instance.updatePlugins(next)
    instance.log('plugin', 'info', `Preset aplicado: ${preset.name}`)
    return maskSecrets(next)
  }

  /** Devuelve true si el error pertenecía a un bot y quedó contenido. */
  handleStrayError (botId: string | undefined, e: unknown): boolean {
    const i = botId ? this.instances.get(botId) : undefined
    if (!i) return false
    logger.error(`Error no controlado en ${i.record.name}; se detiene solo ese bot`, e)
    i.log('error', 'error', `Error interno: ${errorText(e)}. Se detuvo este bot para proteger al resto.`)
    void i.stop('Detenido por un error interno')
    return true
  }

  async shutdown () {
    await Promise.all(this.all().map(b => b.active ? b.stop('La aplicación se cerró').catch(e => logger.error('Error al detener un bot', e)) : undefined))
    this.events.close()
    this.stats.close()
  }
}
