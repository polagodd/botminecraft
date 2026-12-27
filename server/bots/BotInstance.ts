import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import net from 'node:net'
import mineflayer, { type Bot } from 'mineflayer'
import type { BotAction } from '../../shared/schemas.ts'
import type { PostSpawnAction } from '../../shared/plugins.ts'
import { describeStep, type Sequence, type Step } from '../../shared/sequences.ts'
import {
  ACTIVE_STATUSES, CONTROL_KEYS, type ActionResult, type BotError, type BotLive, type BotRecord, type BotStatus, type ControlKey,
  type DeathInfo, type EventCategory, type EventLevel, type MicrosoftPrompt, type PluginConfigMap, type Vec
} from '../../shared/types.ts'
import type { MicrosoftAuth, MinecraftSession } from '../auth/microsoft.ts'
import type { EventStore } from '../db/events.ts'
import type { StatsStore } from '../db/stats.ts'
import { PluginManager } from '../plugins/PluginManager.ts'
import type { PluginHost } from '../plugins/types.ts'
import { Redactor } from '../security/redactor.ts'
import { AppError, errorText } from '../utils/errors.ts'
import type { ConnectionGate } from './connectionGate.ts'
import { botContext } from './context.ts'
import { classifyError, classifyKick, flattenReason } from './disconnect.ts'
import { queryServer, resolveTarget } from './serverStatus.ts'
import { isSupported, protocolOf } from './versions.ts'
import { ActionRecorder, menuStep } from './ActionRecorder.ts'
import { aimPoint, ENTITY_REACH, entityReach, listEntities, rightClickEntity, walk, type WalkOptions } from './entities.ts'
import { itemView, menuTitle } from './inventory.ts'
import { SequenceRunner } from './SequenceRunner.ts'
import { interactBlock, requireBot } from './world.ts'

const require = createRequire(import.meta.url)
const LOGIN_TIMEOUT = 45_000
const TELEPORT_DISTANCE = 10

export interface BotTarget { host: string; port: number; version: string; serverName: string | null }
export interface BotDeps {
  auth: MicrosoftAuth
  events: EventStore
  stats: StatsStore
  gate: ConnectionGate
  viewDistance: () => number
  target: (record: BotRecord) => BotTarget
  sequence: (id: string) => Sequence | null
  onProfile: (botId: string, profile: { id: string; name: string }) => void
}

/** Todo lo que pertenece a un único intento de conexión. Se descarta completo al terminar. */
interface Connection {
  bot: Bot
  listeners: { target: EventEmitter; event: string; fn: (...a: any[]) => void }[]
  timers: Set<NodeJS.Timeout>
  joinedAt: number | null
  countedAt: number | null
  /** Ya apareció vivo en el mundo (puede entrar muerto si se desconectó en la pantalla de muerte). */
  spawned: boolean
  sawDeath: boolean
  finished: boolean
  stopRequested: boolean
  kick: BotError | null
  error: BotError | null
  deathCause: string | null
  lastPosition: Vec | null
  lastActionBar: string
  /** Cambios de mundo o de servidor detrás de un proxy, sin contar reapariciones por muerte. */
  worldChanges: number
}

const round = (v: Vec): Vec => ({ x: Math.round(v.x * 100) / 100, y: Math.round(v.y * 100) / 100, z: Math.round(v.z * 100) / 100 })
const fmt = (v: Vec | null) => v ? `${Math.floor(v.x)}, ${Math.floor(v.y)}, ${Math.floor(v.z)}` : 'posición desconocida'
const finite = (n: unknown): number | null => typeof n === 'number' && Number.isFinite(n) ? n : null
const degrees = (rad: number) => rad * 180 / Math.PI
/** Mineflayer mide el yaw al revés que Minecraft: aquí todo se expone como en la pantalla F3. */
const toGameYaw = (yaw: number) => { const d = ((180 - degrees(yaw)) % 360 + 540) % 360 - 180; return Math.round(d * 10) / 10 }
const toRadYaw = (deg: number) => (180 - deg) * Math.PI / 180

export class BotInstance extends EventEmitter<{ change: []; inventory: [] }> {
  record: BotRecord
  private readonly deps: BotDeps
  readonly plugins: PluginManager
  private readonly redactor = new Redactor()
  private settings: PluginConfigMap
  private status: BotStatus = 'offline'
  private detail: string | null = null
  private error: BotError | null = null
  private conn: Connection | null = null
  /** Cambia con cada inicio o detención, para descartar trabajo asíncrono viejo. */
  private generation = 0
  private attempt = 0
  private reconnectTimer: NodeJS.Timeout | null = null
  private nextAttemptAt: number | null = null
  private microsoft: MicrosoftPrompt | null = null
  private lastDeath: DeathInfo | null = null
  private controls = new Set<ControlKey>()
  private controlTimer: NodeJS.Timeout | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private waiters = new Set<() => void>()
  private readonly runner: SequenceRunner
  private recorder: ActionRecorder | null = null
  /** Acciones del control general, en orden: el bot puede ir más atrasado que el que se está mirando. */
  private following: Promise<unknown> = Promise.resolve()
  private followRun = 0
  private nav: { cancelled: boolean; done: Promise<unknown> } | null = null

  constructor (record: BotRecord, plugins: PluginConfigMap, deps: BotDeps) {
    super()
    this.record = record
    this.deps = deps
    this.settings = plugins
    this.updateSecrets(plugins)
    this.plugins = new PluginManager(plugins, this.createHost(),
      (id, level, message, data) => this.log(level === 'error' ? 'error' : 'plugin', level, message, { ...data, plugin: id }),
      () => this.emit('change'))
    const self = this
    this.runner = new SequenceRunner({
      get bot () { return self.bot },
      get worldChanges () { return self.conn?.worldChanges ?? 0 },
      get loginPending () { return self.plugins.statuses().some(p => p.id === 'server-login' && p.state === 'waiting') },
      execute: a => this.execute(requireBot(this.bot), a),
      log: (level, message) => this.log(level === 'error' ? 'error' : 'plugin', level, message, { plugin: 'server-selector' }),
      changed: () => this.emit('change')
    })
  }

  get id () { return this.record.id }
  get bot () { return this.conn?.bot ?? null }
  get active () { return ACTIVE_STATUSES.includes(this.status) }
  get currentStatus () { return this.status }
  /** Recursos vivos asociados a este bot; debe volver a cero al detenerlo. */
  get resourceCount () {
    return (this.conn ? 1 + this.conn.timers.size + this.conn.listeners.length : 0) + this.plugins.activeResources + (this.reconnectTimer ? 1 : 0) + (this.controlTimer ? 1 : 0) + this.waiters.size
  }

  log (category: EventCategory, level: EventLevel, message: string, data: Record<string, unknown> | null = null) {
    this.deps.events.append(this.id, category, level, this.redactor.redact(message), data && this.redactor.redactDeep(data))
  }

  // ───────────────────────── Ciclo de vida ─────────────────────────

  start () {
    if (this.active) throw new AppError(409, `${this.record.name} ya está en marcha`)
    this.attempt = 0
    this.error = null
    this.plugins.start()
    this.launch()
  }

  async stop (reason = 'Detenido por el usuario') {
    if (!this.active && !this.conn) { this.setStatus('offline'); this.error = null; this.emit('change'); return }
    this.generation++
    this.cancelReconnect()
    this.wakeWaiters()
    this.microsoft = null
    const conn = this.conn
    this.plugins.stop()
    if (conn) {
      conn.stopRequested = true
      this.setStatus('stopping')
      await this.closeSocket(conn, reason)
      this.finish(conn, reason)
    }
    this.attempt = 0
    this.error = null
    this.setStatus('offline')
    this.log('connection', 'info', reason)
  }

  async restart () {
    if (this.active) await this.stop('Reiniciando')
    this.start()
  }

  updateRecord (record: BotRecord) { this.record = record; this.emit('change') }

  updatePlugins (plugins: PluginConfigMap) {
    this.settings = plugins
    this.updateSecrets(plugins)
    this.plugins.apply(plugins)
    if (this.status === 'reconnecting' && !plugins['auto-reconnect']?.enabled) {
      this.cancelReconnect()
      this.plugins.stop()
      this.attempt = 0
      this.setStatus('offline')
      this.log('connection', 'info', 'Reconexión cancelada: se desactivó Auto Reconnect')
    }
    this.emit('change')
  }

  private updateSecrets (plugins: PluginConfigMap) { this.redactor.setSecrets([String(plugins['server-login']?.config.password ?? '')]) }

  private setStatus (status: BotStatus, detail: string | null = null) {
    this.status = status
    this.detail = detail
    this.emit('change')
  }

  private cancelReconnect () {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.nextAttemptAt = null
  }

  private wakeWaiters () { for (const w of [...this.waiters]) w() }
  /** Espera que se corta de inmediato si se detiene el bot. */
  private wait (ms: number) {
    return new Promise<void>(resolve => {
      const done = () => { clearTimeout(t); this.waiters.delete(done); resolve() }
      const t = setTimeout(done, ms)
      this.waiters.add(done)
    })
  }

  private launch () {
    const gen = ++this.generation
    botContext.run({ botId: this.id }, () => {
      this.connect(gen).catch(e => {
        if (gen !== this.generation) return
        this.failBeforeConnecting(classifyError(e))
      })
    })
  }

  private failBeforeConnecting (error: BotError) {
    this.deps.stats.add(this.id, { errors: 1 })
    this.microsoft = null
    this.settle(error, false, 0)
  }

  private async connect (gen: number) {
    const stale = () => gen !== this.generation
    const target = this.deps.target(this.record)
    const retrying = this.attempt > 0

    let session: MinecraftSession | null = null
    if (this.record.auth === 'microsoft') {
      this.setStatus('authenticating', 'Verificando la cuenta de Microsoft')
      session = await this.authenticate(stale)
      if (!session || stale()) return
    }

    const delay = this.deps.gate.reserve(target.host, target.port)
    if (delay > 0) {
      this.setStatus('queued', `Turno para ${target.host} en ${Math.ceil(delay / 1000)} s`)
      await this.wait(delay)
      if (stale()) return
    }

    this.setStatus('connecting', `Conectando a ${target.host}:${target.port}`)
    if (!retrying) this.log('connection', 'info', `Conectando a ${target.host}:${target.port} (${target.version === 'auto' ? 'versión automática' : target.version})`)

    let version = target.version
    if (version === 'auto') {
      const s = await queryServer(target.host, target.port, 'auto')
      if (stale()) return
      if (!s.online) return this.failBeforeConnecting({ kind: 'transient', message: s.error ?? 'El servidor no respondió', hint: 'La detección automática necesita que el servidor responda a consultas de estado.' })
      if (!s.supported || !s.resolvedVersion) return this.failBeforeConnecting({ kind: 'permanent', message: s.compatibilityNote ?? 'Versión no soportada', hint: 'Esperá una actualización de Mineflayer o usá un servidor compatible.' })
      version = s.resolvedVersion
      this.log('connection', 'info', `Versión detectada: ${version} (protocolo ${s.protocol})`)
    } else if (!isSupported(version)) {
      return this.failBeforeConnecting({ kind: 'permanent', message: `Mineflayer no soporta Minecraft ${version}`, hint: 'Elegí otra versión en la configuración.' })
    }

    const resolved = await resolveTarget(target.host, target.port)
    if (stale()) return

    const bot = mineflayer.createBot({
      host: resolved.host,
      port: resolved.port,
      username: session?.profile.name ?? this.record.username,
      version,
      respawn: false,
      hideErrors: true,
      logErrors: false,
      viewDistance: this.deps.viewDistance(),
      checkTimeoutInterval: 30_000,
      connect: (client: any) => client.setSocket(net.connect(resolved.port, resolved.host)),
      // La sesión ya fue obtenida por el flujo oficial; aquí solo se entrega al cliente.
      ...(session
        ? { auth: (client: any, options: any) => {
            Object.assign(client, session.certificates)
            client.session = { accessToken: session.token, selectedProfile: session.profile, availableProfile: [session.profile] }
            client.username = session.profile.name
            options.accessToken = session.token
            options.haveCredentials = true
            client.emit('session', client.session)
            options.connect(client)
          } }
        : { auth: 'offline' as const })
    } as any)

    const conn: Connection = {
      bot, listeners: [], timers: new Set(), joinedAt: null, countedAt: null, spawned: false, sawDeath: false, finished: false, stopRequested: false,
      kick: null, error: null, deathCause: null, lastPosition: null, lastActionBar: '', worldChanges: 0
    }
    this.conn = conn
    this.wire(conn)
  }

  private async authenticate (stale: () => boolean): Promise<MinecraftSession | null> {
    try {
      const session = await this.deps.auth.getSession(this.id, prompt => {
        if (stale()) return
        this.microsoft = prompt
        this.setStatus('authenticating', 'Esperando que inicies sesión en Microsoft')
        this.log('connection', 'warn', `Iniciá sesión en ${prompt.verificationUri} con el código ${prompt.userCode}`)
      })
      if (!stale()) { this.microsoft = null; this.deps.onProfile(this.id, session.profile) }
      return session
    } catch (e: any) {
      const c = classifyError(e)
      // Sin Internet se puede reintentar; cualquier otro fallo de cuenta requiere al usuario.
      if (c.kind !== 'transient' || !e?.code) c.kind = 'auth'
      c.hint ??= 'Volvé a iniciar sesión en Microsoft desde la configuración del bot.'
      if (!stale()) this.failBeforeConnecting(c)
      return null
    }
  }

  // ───────────────────────── Eventos de la conexión ─────────────────────────

  private listen (conn: Connection, target: EventEmitter, event: string, handler: (...a: any[]) => void) {
    const fn = (...args: any[]) => {
      try { handler(...args) } catch (e) { this.log('error', 'error', `Error interno en ${event}: ${errorText(e)}`) }
    }
    target.on(event, fn)
    conn.listeners.push({ target, event, fn })
  }

  private later (conn: Connection, ms: number, fn: () => void) {
    const t = setTimeout(() => { conn.timers.delete(t); if (!conn.finished) fn() }, ms)
    conn.timers.add(t)
  }

  private wire (conn: Connection) {
    const { bot } = conn
    const on = (e: string, h: (...a: any[]) => void) => this.listen(conn, bot as any, e, h)

    on('error', (e: any) => {
      const error = classifyError(e)
      conn.error ??= error
      this.deps.stats.add(this.id, { errors: 1 })
      // Tras el error de red el cliente emite 'end'; si no lo hace, se cierra desde acá.
      this.later(conn, 1500, () => this.end(conn, error.message))
    })
    on('kicked', (reason: unknown) => {
      const raw = flattenReason(reason)
      let shown = raw
      try {
        const Chat = require('prismarine-chat')(bot.registry)
        shown = (typeof reason === 'string' ? new Chat(JSON.parse(reason)) : Chat.fromNotch(reason)).toString().trim() || raw
      } catch { /* el motivo no es un componente de chat */ }
      conn.kick = classifyKick(raw, shown)
    })
    on('end', (reason: string) => {
      // En Windows el corte del socket puede adelantarse al motivo del kick, que todavía se está descomprimiendo.
      if (conn.kick) this.end(conn, reason)
      else this.later(conn, 250, () => this.end(conn, reason))
    })
    on('login', () => this.setStatus(conn.joinedAt ? 'online' : 'connecting', conn.joinedAt ? null : 'Entrando al mundo'))
    on('spawn', () => this.onSpawn(conn))
    on('death', () => this.onDeath(conn))
    on('health', () => this.emit('change'))
    on('game', () => this.emit('change'))
    on('sleep', () => { this.log('action', 'info', 'El bot se durmió'); this.emit('change') })
    on('wake', () => { this.log('action', 'info', 'El bot se despertó'); this.emit('change') })
    on('spawnReset', () => this.log('respawn', 'warn', 'La cama falta o está obstruida: el servidor usó el spawn del mundo'))
    on('message', (msg: any, position: string) => this.onMessage(conn, msg, position))
    on('move', () => {
      const p = bot.entity?.position
      if (!p) return
      const last = conn.lastPosition
      if (last && bot.isAlive) {
        const d = Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)
        if (d > 0.001 && d < TELEPORT_DISTANCE) this.deps.stats.add(this.id, { distance: d })
      }
      conn.lastPosition = { x: p.x, y: p.y, z: p.z }
    })
    on('windowOpen', (w: any) => {
      this.listen(conn, w, 'updateSlot', () => this.emit('inventory'))
      this.recorder?.observe(menuStep(bot, w))
      this.emit('inventory'); this.emit('change')
    })
    on('windowClose', (w: any) => {
      conn.listeners = conn.listeners.filter(l => {
        if (l.target !== w) return true
        l.target.removeListener(l.event, l.fn)
        return false
      })
      this.emit('inventory')
    })
    on('heldItemChanged', () => { this.emit('inventory'); this.emit('change') })
    on('inject_allowed', () => {
      // El inventario se crea al inyectar los módulos de Mineflayer.
      this.later(conn, 0, () => { if (bot.inventory) this.listen(conn, bot.inventory as any, 'updateSlot', () => this.emit('inventory')) })
    })
    const readCause = (packet: any) => {
      if (packet.message === undefined || (packet.event !== undefined && packet.event !== 2)) return
      try {
        const Chat = require('prismarine-chat')(bot.registry)
        const m = packet.message
        conn.deathCause = (typeof m === 'string' ? new Chat(JSON.parse(m)) : Chat.fromNotch(m)).toString() || null
      } catch { conn.deathCause = flattenReason(packet.message) || null }
    }
    const client = bot._client as any
    const worldChanged = () => {
      if (!conn.joinedAt || (conn.sawDeath && this.lastDeath?.respawnedAt === null)) return
      conn.worldChanges++
      this.recorder?.observe({ type: 'waitServer', timeout: 30 })
      this.emit('change')
    }
    for (const e of ['respawn', 'login', 'start_configuration']) this.listen(conn, client, e, worldChanged)
    // El juego descarta el menú abierto al cambiar de mundo, sin que el servidor avise.
    for (const e of ['respawn', 'start_configuration']) this.listen(conn, client, e, () => { const w = bot.currentWindow; if (w) { bot.currentWindow = null; bot.emit('windowClose', w) } })
    // Algunas redes mueven al jugador a la modalidad dentro del mismo mundo.
    let at: Vec | null = null
    on('physicsTick', () => { const p = bot.entity?.position; at = bot.isAlive && p ? { x: p.x, y: p.y, z: p.z } : null })
    this.listen(conn, client, 'position', () => {
      const from = at; const to = bot.entity?.position
      if (from && to && Math.hypot(to.x - from.x, to.z - from.z) >= 48) worldChanged()
      at = to ? { x: to.x, y: to.y, z: to.z } : null
    })
    // Mineflayer no procesa estas correcciones del cursor, que llegan cuando un menú cancela el clic.
    const { fromNotch } = require('prismarine-item')(bot.registry)
    const cursor = (raw: unknown) => { const w: any = bot.currentWindow; if (w) { w.selectedItem = fromNotch(raw); this.emit('inventory') } }
    this.listen(conn, client, 'set_cursor_item', (p: any) => cursor(p.contents))
    this.listen(conn, client, 'set_slot', (p: any) => { if (p.windowId === -1 && p.slot === -1) cursor(p.item) })
    this.listen(conn, bot._client as any, 'death_combat_event', readCause)
    this.listen(conn, bot._client as any, 'combat_event', readCause)

    this.later(conn, LOGIN_TIMEOUT, () => {
      if (conn.joinedAt) return
      conn.error = { kind: 'transient', message: `No se pudo entrar al mundo en ${LOGIN_TIMEOUT / 1000} segundos`, hint: null }
      void this.closeSocket(conn, 'timeout').then(() => this.end(conn, 'timeout'))
    })

    const second = setInterval(() => { this.countUptime(conn); this.emit('change') }, 1000)
    conn.timers.add(second)
    this.plugins.connect(bot)
  }

  private countUptime (conn: Connection) {
    if (!conn.joinedAt) return
    const now = Date.now()
    this.deps.stats.add(this.id, { uptimeMs: now - (conn.countedAt ?? conn.joinedAt) })
    conn.countedAt = now
  }

  private onSpawn (conn: Connection) {
    const { bot } = conn
    this.markJoined(conn)
    if (!conn.spawned) { conn.spawned = true; this.plugins.join(bot) }
    const death = this.lastDeath
    if (conn.sawDeath && death && death.respawnedAt === null) {
      death.respawnedAt = Date.now()
      this.deps.stats.add(this.id, { respawns: 1 })
      conn.lastPosition = null
      // El servidor envía la posición definitiva junto con la reaparición: dar tiempo a procesarla.
      this.later(conn, 500, () => {
        // Puede morir de nuevo en ese lapso: esa muerte tiene su propia reaparición y no hay que darla por resuelta.
        if (this.lastDeath !== death || bot.health <= 0) {
          this.log('respawn', 'warn', 'Reapareció y volvió a morir enseguida', { from: death.position, delayMs: death.respawnedAt! - death.at })
          return
        }
        death.respawnPosition = bot.entity?.position ? round(bot.entity.position) : null
        this.log('respawn', 'success', `Reapareció en ${fmt(death.respawnPosition)} (murió en ${fmt(death.position)})`,
          { from: death.position, to: death.respawnPosition, delayMs: death.respawnedAt! - death.at })
        this.plugins.respawn(death)
        this.emit('change')
      })
    }
  }

  private markJoined (conn: Connection) {
    if (conn.joinedAt) return
    const { bot } = conn
    conn.joinedAt = Date.now()
    this.error = null
    this.deps.stats.connected(this.id)
    if (this.attempt > 0) this.deps.stats.add(this.id, { reconnects: 1 })
    this.setStatus('online')
    this.log('connection', 'success', `Conectado como ${bot.username} en ${bot.version}, posición ${fmt(bot.entity?.position ?? null)}`)
    this.emit('inventory')
  }

  private onDeath (conn: Connection) {
    const { bot } = conn
    this.releaseControls()
    conn.sawDeath = true
    if (!conn.joinedAt) {
      // Entró en la pantalla de muerte de una sesión anterior: no es una muerte nueva.
      this.markJoined(conn)
      const p = bot.entity?.position
      if (this.lastDeath?.respawnedAt !== null) {
        this.lastDeath = { at: Date.now(), cause: null, position: p ? round(p) : null, dimension: bot.game?.dimension ?? null, respawnedAt: null, respawnPosition: null }
      }
      this.log('death', 'warn', 'El bot entró muerto: había quedado en la pantalla de muerte')
      this.plugins.death(this.lastDeath!)
      return
    }
    const death: DeathInfo = {
      at: Date.now(), cause: null, position: bot.entity?.position ? round(bot.entity.position) : null,
      dimension: bot.game?.dimension ?? null, respawnedAt: null, respawnPosition: null
    }
    this.lastDeath = death
    this.deps.stats.add(this.id, { deaths: 1 })
    // La causa llega en un paquete aparte, antes o después de que la vida baje a cero.
    this.later(conn, 100, () => {
      death.cause = conn.deathCause
      conn.deathCause = null
      this.log('death', 'error', `Murió en ${fmt(death.position)}${death.cause ? `: ${death.cause}` : ' (causa no informada por el servidor)'}`,
        { position: death.position, dimension: death.dimension, cause: death.cause })
      this.emit('change')
    })
    this.plugins.death(death)
    this.emit('change')
  }

  private onMessage (conn: Connection, msg: any, position: string) {
    const text = String(msg.toString()).trim()
    if (!text) return
    let motd: string | undefined
    try { motd = msg.toMotd() } catch { /* sin formato */ }
    if (position === 'game_info') {
      if (text === conn.lastActionBar) return
      conn.lastActionBar = text
      this.log('server', 'info', text, { motd, actionBar: true })
      return
    }
    const player = position === 'chat' || /^<[^>]{1,40}> /.test(text)
    this.log(player ? 'chat' : 'server', 'info', text, { motd })
  }

  // ───────────────────────── Fin de la conexión ─────────────────────────

  private closeSocket (conn: Connection, reason: string): Promise<void> {
    const client = conn.bot._client as any
    const socket: net.Socket | undefined = client.socket
    if (!socket || socket.destroyed) { try { conn.bot.end(reason) } catch { /* ya cerrado */ } return Promise.resolve() }
    return new Promise(resolve => {
      const done = () => { clearTimeout(t); resolve() }
      const t = setTimeout(() => { socket.destroy(); done() }, 1500)
      socket.once('close', done)
      try { conn.bot.end(reason) } catch { socket.destroy() }
    })
  }

  private finish (conn: Connection, reason: string) {
    if (conn.finished) return
    conn.finished = true
    for (const t of conn.timers) clearTimeout(t)
    conn.timers.clear()
    this.stopNavigation()
    this.followRun++
    this.runner.stop('El bot se desconectó')
    this.recorder?.finish()
    this.releaseControls()
    // Errores tardíos del socket no deben escapar como excepción global.
    conn.bot.on('error', () => {})
    for (const l of conn.listeners) l.target.removeListener(l.event, l.fn)
    conn.listeners = []
    const socket: net.Socket | undefined = (conn.bot._client as any).socket
    if (socket && !socket.destroyed) { socket.on('error', () => {}); socket.destroy() }
    // Si la conexión nunca emitió 'end', los timers internos de Mineflayer seguirían vivos.
    if (!(conn.bot._client as any).ended) conn.bot._client.emit('end' as any, reason as any)
    if (this.conn === conn) this.conn = null
    this.countUptime(conn)
    if (conn.joinedAt) this.deps.stats.add(this.id, { disconnects: 1 })
    this.emit('inventory')
  }

  private end (conn: Connection, reason: string) {
    if (conn.finished || conn.stopRequested) return
    const onlineMs = conn.joinedAt ? Date.now() - conn.joinedAt : 0
    const error = conn.kick ?? conn.error ?? {
      kind: 'transient' as const,
      message: reason === 'keepAliveError' ? 'El servidor dejó de responder' : conn.joinedAt ? 'Se perdió la conexión con el servidor' : 'El servidor cerró la conexión durante el ingreso',
      hint: null
    }
    this.finish(conn, reason)
    this.generation++
    this.settle(error, !!conn.joinedAt, onlineMs)
  }

  /** Decide el estado final tras una caída. Auto Reconnect puede programar un nuevo intento. */
  private settle (error: BotError, wasOnline: boolean, onlineMs: number) {
    error = { ...error, message: this.redactor.redact(error.message) }
    this.error = error
    this.log(error.kind === 'transient' ? 'connection' : 'error', error.kind === 'transient' ? 'warn' : 'error', wasOnline ? `Desconectado: ${error.message}` : `No se pudo conectar: ${error.message}`, { kind: error.kind, hint: error.hint })
    this.plugins.disconnect({ ...error, wasOnline, onlineMs })
    if (this.reconnectTimer) return
    this.plugins.stop()
    this.attempt = 0
    this.setStatus('error')
  }

  // ───────────────────────── Controles y acciones ─────────────────────────

  setControl (key: ControlKey, state: boolean) {
    const bot = requireBot(this.bot)
    if (!this.plugins.isEnabled('movement')) throw new AppError(409, 'Activá el plugin Movement para controlar el bot')
    if (state && !bot.isAlive) throw new AppError(409, 'El bot está muerto')
    if (state) { this.stopNavigation(); this.recorder?.moved() }
    bot.setControlState(key, state)
    if (state) this.controls.add(key); else this.controls.delete(key)
    this.armControlTimeout()
    this.emit('change')
  }

  /** El navegador renueva periódicamente las teclas presionadas. */
  keepControls () { this.armControlTimeout() }

  private armControlTimeout () {
    if (this.controlTimer) clearTimeout(this.controlTimer)
    this.controlTimer = null
    if (!this.controls.size) return
    this.controlTimer = setTimeout(() => {
      this.releaseControls()
      this.log('action', 'warn', 'Movimiento detenido: el navegador dejó de enviar señales')
    }, Number(this.settings.movement!.config.maxHoldMs))
  }

  releaseControls () {
    if (this.controlTimer) clearTimeout(this.controlTimer)
    this.controlTimer = null
    this.controls.clear()
    const bot = this.conn?.bot
    if (bot?.entity) for (const k of CONTROL_KEYS) if (bot.getControlState(k)) bot.setControlState(k, false)
    this.emit('change')
  }

  look (dyaw: number, dpitch: number) {
    const bot = requireBot(this.bot)
    if (!this.plugins.isEnabled('movement')) throw new AppError(409, 'Activá el plugin Movement para controlar el bot')
    const pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, bot.entity.pitch - dpitch * Math.PI / 180))
    void bot.look(bot.entity.yaw - dyaw * Math.PI / 180, pitch, true).then(() => this.emit('change'), () => {})
  }

  private send (text: string) {
    const bot = requireBot(this.bot)
    if (/[\r\n\0]/.test(text)) throw new AppError(400, 'El mensaje debe ser de una sola línea')
    this.log('command', 'info', this.redactor.redactCommand(text), { command: text.startsWith('/') })
    bot.chat(text)
  }

  private exclusive<T> (fn: (bot: Bot) => Promise<T>): Promise<T> {
    const run = async () => {
      const bot = requireBot(this.bot)
      let timer: NodeJS.Timeout | undefined
      try {
        // Una acción que nunca responde no puede trabar la cola.
        return await Promise.race([fn(bot), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AppError(504, 'El servidor no respondió a la acción')), 12_000) })])
      } finally { clearTimeout(timer) }
    }
    const result = this.queue.then(run, run)
    this.queue = result.catch(() => {})
    return result
  }

  async perform (action: BotAction): Promise<ActionResult> {
    const bot = requireBot(this.bot)
    let result: ActionResult
    const undo = this.recorder?.before(bot, action)
    try { result = await this.execute(bot, action) } catch (e) {
      if (e instanceof AppError && e.status !== 504) { undo?.(); throw e }
      result = { outcome: 'rejected', message: errorText(e) }
    }
    if (result.outcome === 'rejected') undo?.()
    this.recorder?.after(this.bot)
    this.emit('change')
    if (action.type !== 'chat' && action.type !== 'look') {
      this.log('action', { accepted: 'success', rejected: 'error', unconfirmed: 'warn' }[result.outcome] as EventLevel, result.message, { action: action.type, outcome: result.outcome })
    }
    return result
  }

  private async execute (bot: Bot, a: BotAction): Promise<ActionResult> {
    const ok = (message: string): ActionResult => ({ outcome: 'accepted', message })
    const sent = (message: string): ActionResult => ({ outcome: 'unconfirmed', message })
    const no = (message: string): ActionResult => ({ outcome: 'rejected', message })
    if (!bot.isAlive && !['chat', 'respawn'].includes(a.type)) return no('El bot está muerto.')
    switch (a.type) {
      case 'chat': this.send(a.text); return sent('Mensaje enviado.')
      case 'respawn': {
        if (bot.isAlive) return no('El bot está vivo.')
        const done = this.waitFor(bot, 'spawn', 5000)
        bot.respawn()
        return await done ? ok('El servidor aceptó la reaparición.') : no('El servidor no permitió reaparecer.')
      }
      case 'look': await bot.look(toRadYaw(a.yaw), -a.pitch * Math.PI / 180, true); this.emit('change'); return sent('Orientación enviada.')
      case 'stopMovement': this.stopNavigation(); this.releaseControls(); return ok('Movimiento detenido.')
      case 'interactBlock': return this.exclusive(b => interactBlock(b, a.x, a.y, a.z))
      case 'useItem': {
        const held = bot.heldItem
        if (!held) return no('El bot no tiene nada en la mano.')
        return this.exclusive(async b => {
          const before = `${held.name}:${held.count}`
          b.activateItem()
          await new Promise(r => setTimeout(r, 2000))
          b.deactivateItem()
          await new Promise(r => setTimeout(r, 200))
          const now = b.heldItem
          return `${now?.name}:${now?.count}` !== before ? ok(`Se usó ${held.displayName}.`) : sent(`Uso de ${held.displayName} enviado; el inventario no cambió.`)
        })
      }
      case 'wake':
        if (!bot.isSleeping) return no('El bot no está durmiendo.')
        await bot.wake()
        return await this.waitFor(bot, 'wake', 2000) ? ok('El bot se levantó.') : sent('Pedido enviado; el servidor no confirmó.')
      case 'selectHotbar': bot.setQuickBarSlot(a.slot); this.emit('change'); return sent(`Slot ${a.slot + 1} seleccionado.`)
      case 'moveItem': return this.exclusive(async b => {
        const w: any = b.currentWindow ?? b.inventory
        const item = w.slots[a.from]
        if (!item) return no('El slot de origen está vacío.')
        if (a.to >= w.slots.length) return no('El slot de destino no existe.')
        if (a.from === a.to) return no('Origen y destino son el mismo slot.')
        await b.moveSlotItem(a.from, a.to)
        return this.verifySlot(b, w, a.to, item.name, `${item.displayName} movido.`)
      })
      case 'equipItem': return this.exclusive(async b => {
        if (b.currentWindow) return no('Cerrá el contenedor antes de equipar.')
        const item = b.inventory.slots[a.slot]
        if (!item) return no('Ese slot está vacío.')
        await b.equip(item, a.destination)
        const dest = { hand: 36 + b.quickBarSlot, head: 5, torso: 6, legs: 7, feet: 8, 'off-hand': 45 }[a.destination]
        return this.verifySlot(b, b.inventory, dest, item.name, `${item.displayName} equipado.`)
      })
      case 'dropItem': return this.exclusive(async b => {
        const w: any = b.currentWindow ?? b.inventory
        const item = w.slots[a.slot]
        if (!item) return no('Ese slot está vacío.')
        const before = item.count; const name = item.displayName
        await b.clickWindow(a.slot, a.all ? 1 : 0, 4)
        await new Promise(r => setTimeout(r, 350))
        const left = w.slots[a.slot]?.count ?? 0
        this.emit('inventory')
        return left < before ? ok(`${before - left} × ${name} al suelo.`) : no(`El servidor no permitió soltar ${name}.`)
      })
      case 'closeWindow':
        if (!bot.currentWindow) return no('No hay ningún contenedor abierto.')
        bot.closeWindow(bot.currentWindow)
        this.emit('inventory')
        return ok('Contenedor cerrado.')
      case 'clickWindow': return this.exclusive(async b => {
        const w: any = b.currentWindow
        if (!w) return no('No hay ningún menú abierto.')
        if (a.slot >= w.slots.length) return no('Ese slot no existe en el menú.')
        const item = itemView(w.slots[a.slot], b)
        const seen = this.witness(b, 700, w)
        await b.clickWindow(a.slot, a.button === 'left' ? 0 : 1, 0)
        const evidence = await seen
        this.emit('inventory')
        const what = item ? `Clic en ${item.customName ?? item.displayName}` : `Clic en el slot ${a.slot}`
        return evidence ? ok(`${what}. ${evidence}`) : sent(`${what} enviado.`)
      })
      case 'useHotbar': return this.exclusive(async b => {
        const item = itemView(b.inventory.slots[36 + a.slot], b)
        if (!item) return no(`El slot ${a.slot + 1} de la hotbar está vacío.`)
        if (b.currentWindow) return no('Cerrá el menú antes de usar un objeto.')
        b.setQuickBarSlot(a.slot)
        await new Promise(r => setTimeout(r, 120))
        const seen = this.witness(b, 1500)
        b.activateItem()
        await new Promise(r => setTimeout(r, 100))
        b.deactivateItem()
        const evidence = await seen
        this.emit('change')
        const name = item.customName ?? item.displayName
        return evidence ? ok(`${name} usado. ${evidence}`) : sent(`Uso de ${name} enviado.`)
      })
      case 'lookAtEntity': {
        const e = bot.entities[a.id]
        if (!e) return no('Esa entidad ya no está cerca.')
        await bot.lookAt(aimPoint(bot, e), true)
        return ok(`Mirando a ${this.entityName(bot, a.id)}.`)
      }
      case 'interactEntity': return this.exclusive(async b => {
        const e = b.entities[a.id]
        if (!e) return no('Esa entidad ya no está cerca.')
        const name = this.entityName(b, a.id); const reach = entityReach(b, e)
        if (reach > ENTITY_REACH) return no(`${name} está a ${reach.toFixed(1)} bloques; el alcance es ${ENTITY_REACH}. Caminá hacia allí primero.`)
        const seen = this.witness(b, 2000)
        await rightClickEntity(b, e)
        const evidence = await seen
        return evidence ? ok(`${name}: ${evidence}`) : sent(`Clic derecho enviado a ${name}; el servidor no mostró ninguna respuesta.`)
      })
      case 'walkToEntity': {
        if (!bot.entities[a.id]) return no('Esa entidad ya no está cerca.')
        const e = () => bot.entities[a.id]
        return this.navigate(bot, this.entityName(bot, a.id), {
          target: () => e()?.position ?? null, range: 1, timeoutMs: a.timeout * 1000,
          arrived: stuck => !!e() && entityReach(bot, e()!) <= (stuck ? Math.max(a.distance, ENTITY_REACH) : a.distance)
        })
      }
      case 'walkTo': {
        const to = { x: a.x + 0.5, y: a.y, z: a.z + 0.5 }
        return this.navigate(bot, fmt(a), {
          target: () => to, range: 0, timeoutMs: a.timeout * 1000,
          arrived: stuck => { const p = bot.entity.position; return Math.hypot(p.x - to.x, p.z - to.z) <= (stuck ? 1.5 : 0.6) && Math.abs(p.y - to.y) <= 1.5 }
        })
      }
    }
  }

  private entityName (bot: Bot, id: number) {
    const e = listEntities(bot).find(v => v.id === id)
    return e?.labels.find(l => !/\d/.test(l)) ?? e?.labels[0] ?? (e?.name || e?.typeName || 'la entidad')
  }

  /** Espera una respuesta visible del servidor: un menú, un cambio de mundo o una actualización de la ventana indicada. */
  private witness (bot: Bot, ms: number, window?: any): Promise<string | null> {
    const client = bot._client as any
    return new Promise(resolve => {
      const done = (v: string | null) => {
        clearTimeout(t)
        bot.removeListener('windowOpen', opened); bot.removeListener('windowClose', closed)
        for (const e of ['respawn', 'start_configuration']) client.removeListener(e, moved)
        for (const e of ['set_slot', 'window_items']) client.removeListener(e, updated)
        resolve(v)
      }
      const opened = (w: any) => done(`Se abrió el menú «${menuTitle(bot, w)}».`)
      const closed = () => done('El menú se cerró.')
      const moved = () => done('El servidor cambió al bot de mundo.')
      const updated = (p: any) => { if (window && p.windowId === window.id) setTimeout(() => done('El menú se actualizó.'), 150) }
      const t = setTimeout(() => done(null), ms)
      bot.on('windowOpen', opened); bot.on('windowClose', closed)
      for (const e of ['respawn', 'start_configuration']) client.on(e, moved)
      for (const e of ['set_slot', 'window_items']) client.on(e, updated)
    })
  }

  private async navigate (bot: Bot, name: string, o: Omit<WalkOptions, 'cancelled'>): Promise<ActionResult> {
    this.stopNavigation()
    await this.nav?.done
    this.releaseControls()
    const nav = { cancelled: false, done: Promise.resolve() as Promise<unknown> }
    const walking = walk(bot, { ...o, cancelled: () => nav.cancelled || this.bot !== bot })
    nav.done = walking.catch(() => {})
    this.nav = nav
    this.emit('change')
    try {
      await walking
      return { outcome: 'accepted', message: `Llegó a ${name}.` }
    } catch (e) {
      return { outcome: 'rejected', message: `No llegó a ${name}. ${errorText(e)}` }
    } finally {
      if (this.nav === nav) this.nav = null
      this.emit('change')
    }
  }

  private stopNavigation () { if (this.nav) this.nav.cancelled = true }

  // ───────────────────────── Secuencias y grabación ─────────────────────────

  /** Reproducción pedida desde el navegador: el avance se ve en el estado del bot. */
  playSequence (what: string | { name: string; steps: Step[] }) {
    requireBot(this.bot)
    const s = typeof what === 'string' ? this.deps.sequence(what) : { id: null, ...what }
    if (!s) throw new AppError(404, 'Esa secuencia ya no existe')
    if (this.runner.running) throw new AppError(409, 'Ya hay una secuencia en marcha')
    if (this.recorder?.recording) throw new AppError(409, 'Terminá la grabación antes de reproducir')
    const c = this.settings['server-selector']!.config
    this.runner.run({ id: s.id, name: s.name || 'Sin guardar', steps: s.steps, retries: Number(c.retries), retryDelayMs: Number(c.retryDelay) * 1000 }).catch(() => { /* el motivo queda en el estado y en los logs */ })
  }

  stopSequence () { this.followRun++; this.runner.stop(); this.stopNavigation() }

  /** Repite en este bot lo que se hizo sobre otro, esperando a que su propio menú o NPC esté listo. */
  follow (steps: Step[]): Promise<ActionResult> {
    const turn = this.followRun
    const run = async (): Promise<ActionResult> => {
      const no = (message: string): ActionResult => ({ outcome: 'rejected', message })
      if (turn !== this.followRun) return no('Detenido')
      if (!this.bot) return no('El bot no está conectado')
      if (this.runner.running) return no('Está ejecutando una secuencia')
      try {
        await this.runner.run({ id: null, name: 'Control general', steps, retries: 0, retryDelayMs: 0 })
        return { outcome: 'accepted', message: describeStep(steps.at(-1)!) }
      } catch (e) { return no(errorText(e)) }
    }
    const result = this.following.then(run)
    this.following = result
    return result
  }

  controlRecording (op: 'start' | 'stop' | 'discard') {
    if (op === 'start') {
      requireBot(this.bot)
      if (this.runner.running) throw new AppError(409, 'Detené la secuencia antes de grabar')
      this.recorder = new ActionRecorder()
    } else if (op === 'stop') this.recorder?.finish()
    else this.recorder = null
    this.emit('change')
  }

  /** El servidor corrige el inventario si rechaza un movimiento: comprobar después de esa corrección. */
  private async verifySlot (bot: Bot, window: any, slot: number, name: string, message: string): Promise<ActionResult> {
    await new Promise(r => setTimeout(r, 350))
    if (window.slots[slot]?.name === name) { this.emit('inventory'); return { outcome: 'accepted', message } }
    // Tras un rechazo el ítem queda en el cursor del servidor; cerrar la ventana lo devuelve al inventario.
    window.selectedItem = null
    bot.closeWindow(window)
    await new Promise(r => setTimeout(r, 250))
    this.emit('inventory')
    return { outcome: 'rejected', message: 'El servidor no permitió ese cambio de inventario.' }
  }

  private waitFor (bot: Bot, event: string, ms: number): Promise<boolean> {
    return new Promise(resolve => {
      const done = (v: boolean) => { clearTimeout(t); bot.removeListener(event as any, yes); resolve(v) }
      const yes = () => done(true)
      const t = setTimeout(() => done(false), ms)
      bot.once(event as any, yes)
    })
  }

  private async runPluginAction (a: PostSpawnAction): Promise<string> {
    const outcome = (r: ActionResult) => { if (r.outcome === 'rejected') throw new Error(r.message); return r.message }
    switch (a.type) {
      case 'command': this.send(a.text); return 'comando enviado'
      case 'wait': await this.wait(a.seconds * 1000); return 'espera completada'
      case 'slot': return outcome(await this.execute(requireBot(this.bot), { type: 'selectHotbar', slot: a.slot }))
      case 'look': return outcome(await this.execute(requireBot(this.bot), a))
      case 'interact': return outcome(await this.execute(requireBot(this.bot), { type: 'interactBlock', x: Math.floor(a.x), y: Math.floor(a.y), z: Math.floor(a.z) }))
      case 'use': return outcome(await this.execute(requireBot(this.bot), { type: 'useItem' }))
      case 'still': this.releaseControls(); return 'movimiento detenido'
    }
  }

  private createHost (): PluginHost {
    const self = this
    return {
      get bot () { return self.bot },
      get attempt () { return self.attempt },
      send: text => this.send(text),
      exclusive: fn => this.exclusive(fn),
      runAction: a => this.runPluginAction(a),
      stopMovement: () => this.releaseControls(),
      runSequence: async (id, options) => {
        const s = this.deps.sequence(id)
        if (!s) throw new Error('La secuencia elegida ya no existe')
        await this.runner.run({ id: s.id, name: s.name, steps: s.steps, ...options })
      },
      stopSequence: () => this.stopSequence(),
      scheduleReconnect: (delayMs, attempt) => {
        if (this.conn || this.reconnectTimer) return
        this.attempt = attempt
        this.nextAttemptAt = Date.now() + delayMs
        this.reconnectTimer = setTimeout(() => { this.cancelReconnect(); this.launch() }, delayMs)
        this.setStatus('reconnecting')
      },
      giveUpReconnecting: reason => { if (this.error) this.error = { ...this.error, hint: reason } }
    }
  }

  // ───────────────────────── Estado público ─────────────────────────

  live (): BotLive {
    const conn = this.conn
    const base: BotLive = {
      id: this.id, status: this.status, detail: this.detail, error: this.error, attempt: this.attempt, nextAttemptAt: this.nextAttemptAt,
      connectedAt: conn?.joinedAt ?? null, gameVersion: null, protocol: null, ping: null, alive: true, health: null, food: null, saturation: null,
      level: null, position: null, yaw: null, pitch: null, dimension: null, gameMode: null, sleeping: false, quickBarSlot: null, heldItem: null,
      controls: [...this.controls], lastDeath: this.lastDeath, stats: { ...this.deps.stats.get(this.id) }, plugins: this.plugins.statuses(), microsoft: this.microsoft,
      sequence: this.runner.progress, recording: this.recorder?.view() ?? null, walking: !!this.nav
    }
    // Un bot con estado interno dañado no puede impedir que se vea el resto del panel.
    if (conn) { try { Object.assign(base, this.gameState(conn)) } catch { /* se muestran los datos de administración */ } }
    return base
  }

  private gameState ({ bot, joinedAt }: Connection): Partial<BotLive> {
    const version = bot.version ? { gameVersion: bot.version, protocol: protocolOf(bot.version) } : {}
    const e = bot.entity
    if (!joinedAt || !e) return version
    return {
      ...version,
      ping: finite(bot.player?.ping) ?? finite((bot._client as any).latency),
      alive: bot.isAlive !== false && !(bot.health <= 0),
      health: finite(bot.health), food: finite(bot.food), saturation: finite(bot.foodSaturation), level: finite(bot.experience?.level),
      position: round(e.position), yaw: toGameYaw(e.yaw), pitch: Math.round(-degrees(e.pitch) * 10) / 10,
      dimension: bot.game?.dimension ?? null, gameMode: bot.game?.gameMode ?? null,
      sleeping: bot.isSleeping, quickBarSlot: bot.quickBarSlot, heldItem: bot.heldItem?.displayName ?? null
    }
  }
}
