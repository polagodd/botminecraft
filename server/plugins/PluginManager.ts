import type { Bot } from 'mineflayer'
import { PLUGIN_DEFINITIONS } from '../../shared/plugins.ts'
import type { DeathInfo, EventLevel, PluginConfigMap, PluginState, PluginStatus } from '../../shared/types.ts'
import { errorText } from '../utils/errors.ts'
import { PLUGIN_FACTORIES } from './registry.ts'
import { PluginCancelled, type BotPlugin, type DisconnectInfo, type PluginContext, type PluginHost } from './types.ts'

type Log = (pluginId: string, level: EventLevel, message: string, data?: Record<string, unknown>) => void

/** Un plugin en ejecución para un bot: aísla errores y es dueño de sus timers y listeners. */
class PluginRunner {
  enabled = false
  state: PluginState = 'disabled'
  detail: string | null = null
  config: Record<string, any>
  readonly id: string
  private plugin: BotPlugin | null = null
  private timers = new Set<NodeJS.Timeout>()
  private sleepers = new Set<() => void>()
  private listeners: { bot: Bot; event: string; fn: (...a: any[]) => void }[] = []
  private readonly host: PluginHost
  private readonly log: Log
  private readonly changed: () => void

  constructor (id: string, config: Record<string, any>, host: PluginHost, log: Log, changed: () => void) {
    this.id = id; this.config = config; this.host = host; this.log = log; this.changed = changed
  }

  private setState (state: PluginState, detail: string | null = null) {
    if (this.state === state && this.detail === detail) return
    this.state = state; this.detail = detail
    this.changed()
  }

  private fail (e: unknown) {
    if (e instanceof PluginCancelled) return
    const message = errorText(e)
    this.log(this.id, 'error', `Error en el plugin: ${message}`)
    if (this.enabled) this.setState('error', message)
  }

  guard (fn: () => unknown) {
    try {
      const r = fn()
      if (r instanceof Promise) r.catch(e => this.fail(e))
    } catch (e) { this.fail(e) }
  }

  private createContext (): PluginContext {
    const self = this
    return {
      host: this.host,
      get config () { return self.config },
      log: (level, message, data) => this.log(this.id, level, message, data),
      status: (state, detail = null) => { if (this.enabled) this.setState(state, detail) },
      on: (event, handler) => {
        const bot = this.host.bot
        if (!bot) throw new Error('No hay conexión para escuchar eventos')
        const fn = (...args: any[]) => this.guard(() => handler(...args))
        bot.on(event as any, fn)
        this.listeners.push({ bot, event, fn })
      },
      setTimeout: (fn, ms) => {
        const t = setTimeout(() => { this.timers.delete(t); this.guard(fn) }, ms)
        this.timers.add(t)
        return t
      },
      setInterval: (fn, ms) => {
        const t = setInterval(() => this.guard(fn), ms)
        this.timers.add(t)
        return t
      },
      clearTimers: () => this.clearTimers(),
      sleep: ms => new Promise<void>((resolve, reject) => {
        const cancel = () => { this.sleepers.delete(cancel); clearTimeout(t); reject(new PluginCancelled()) }
        const t = setTimeout(() => { this.sleepers.delete(cancel); this.timers.delete(t); resolve() }, ms)
        this.timers.add(t)
        this.sleepers.add(cancel)
      })
    }
  }

  private clearTimers () {
    for (const t of this.timers) clearTimeout(t)
    this.timers.clear()
    for (const cancel of [...this.sleepers]) cancel()
  }

  private clearListeners () {
    for (const { bot, event, fn } of this.listeners) bot.removeListener(event as any, fn)
    this.listeners = []
  }

  enable () {
    if (this.enabled) return
    this.enabled = true
    this.setState('idle')
    this.guard(() => { this.plugin = PLUGIN_FACTORIES[this.id]!(this.createContext()); this.plugin.onEnable?.() })
  }

  disable () {
    if (!this.enabled) return
    this.guard(() => this.plugin?.onDisable?.())
    this.enabled = false
    this.plugin = null
    this.clearTimers()
    this.clearListeners()
    this.setState('disabled')
  }

  call<K extends keyof BotPlugin> (hook: K, ...args: Parameters<NonNullable<BotPlugin[K]>>) {
    if (!this.enabled || !this.plugin?.[hook]) return
    this.guard(() => (this.plugin![hook] as (...a: any[]) => void)(...args))
  }

  disconnected (info: DisconnectInfo) {
    this.clearTimers()
    this.clearListeners()
    if (this.enabled) this.setState('idle')
    this.call('onDisconnect', info)
  }

  get activeResources () { return this.timers.size + this.listeners.length }
}

export class PluginManager {
  private readonly runners: PluginRunner[]
  private running = false
  private joined = false
  private readonly host: PluginHost
  private settings: PluginConfigMap

  constructor (settings: PluginConfigMap, host: PluginHost, log: Log, changed: () => void) {
    this.settings = settings
    this.host = host
    this.runners = PLUGIN_DEFINITIONS.map(d => new PluginRunner(d.id, settings[d.id]!.config, host, log, changed))
  }

  /** El usuario inició el bot: los plugins activados empiezan a funcionar. */
  start () {
    this.running = true
    for (const r of this.runners) if (this.settings[r.id]!.enabled) r.enable()
  }

  stop () {
    this.running = false
    this.joined = false
    for (const r of this.runners) r.disable()
  }

  /** Aplica configuración nueva en vivo, sin reiniciar plugins que no cambiaron. */
  apply (settings: PluginConfigMap) {
    this.settings = settings
    for (const r of this.runners) {
      const next = settings[r.id]!
      const configChanged = JSON.stringify(r.config) !== JSON.stringify(next.config)
      r.config = next.config
      if (!this.running) continue
      if (!next.enabled) r.disable()
      else if (!r.enabled) {
        r.enable()
        // Se activó con el bot ya conectado: ponerlo al día.
        if (this.host.bot) {
          r.call('onConnect', this.host.bot)
          if (this.joined) r.call('onJoin', this.host.bot)
        }
      } else if (configChanged) r.call('onConfigChange')
    }
  }

  connect (bot: Bot) { this.joined = false; for (const r of this.runners) r.call('onConnect', bot) }
  join (bot: Bot) { this.joined = true; for (const r of this.runners) r.call('onJoin', bot) }
  death (d: DeathInfo) { for (const r of this.runners) r.call('onDeath', d) }
  respawn (d: DeathInfo) { for (const r of this.runners) r.call('onRespawn', d) }
  disconnect (info: DisconnectInfo) { this.joined = false; for (const r of this.runners) r.disconnected(info) }

  isEnabled (id: string) { return this.settings[id]?.enabled ?? false }
  statuses (): PluginStatus[] {
    return this.runners.map(r => ({ id: r.id, enabled: this.isEnabled(r.id), state: this.isEnabled(r.id) && r.state === 'disabled' ? 'idle' : r.state, detail: r.detail }))
  }

  get activeResources () { return this.runners.reduce((n, r) => n + r.activeResources, 0) }
}
