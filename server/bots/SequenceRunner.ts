import type { Bot } from 'mineflayer'
import type { Entity } from 'prismarine-entity'
import { describeStep, nameMatches, type Step } from '../../shared/sequences.ts'
import type { BotAction } from '../../shared/schemas.ts'
import type { ActionResult, EventLevel, SequenceProgress } from '../../shared/types.ts'
import { AppError, errorText } from '../utils/errors.ts'
import { entityReach, ENTITY_REACH, findEntity } from './entities.ts'
import { itemView, menuTitle } from './inventory.ts'

export interface RunnerHost {
  readonly bot: Bot | null
  /** Aumenta con cada cambio de mundo o de servidor detrás de un proxy. */
  readonly worldChanges: number
  readonly loginPending: boolean
  execute (a: BotAction): Promise<ActionResult>
  log (level: EventLevel, message: string): void
  changed (): void
}
export interface RunOptions { id: string | null; name: string; steps: Step[]; retries: number; retryDelayMs: number; onProgress?: (p: SequenceProgress) => void }

class Cancelled extends Error { constructor () { super('Secuencia detenida') } }
const POLL = 100

export class SequenceRunner {
  progress: SequenceProgress | null = null
  private token = 0
  private readonly host: RunnerHost
  constructor (host: RunnerHost) { this.host = host }

  get running () { return this.progress?.state === 'running' }

  /** Corta la secuencia en curso. El trabajo pendiente se descarta en su próxima espera. */
  stop (reason = 'Detenida') {
    if (!this.running) return
    this.token++
    this.update({ state: 'stopped', error: reason })
  }

  clear () { this.token++; this.progress = null }

  private update (p: Partial<SequenceProgress>) {
    if (this.progress) this.progress = { ...this.progress, ...p }
    this.host.changed()
  }

  async run (o: RunOptions): Promise<void> {
    if (this.running) throw new AppError(409, 'Ya hay una secuencia en marcha')
    const token = ++this.token
    this.progress = { id: o.id, name: o.name, state: 'running', step: 0, total: o.steps.length, label: '', attempt: 1, error: null }
    const notify = () => { if (token === this.token && this.progress) o.onProgress?.(this.progress) }
    for (let attempt = 1; ; attempt++) {
      try {
        await this.once(o.steps, token, attempt, notify)
        if (token !== this.token) throw new Cancelled()
        this.host.log('success', `Secuencia «${o.name}» completada`)
        this.update({ state: 'done', step: o.steps.length, label: 'Completada' })
        notify()
        return
      } catch (e) {
        if (token !== this.token) throw new Cancelled()
        const failed = this.progress!
        const message = `Paso ${failed.step} (${failed.label}): ${errorText(e)}`
        if (attempt > o.retries || !this.host.bot) {
          this.host.log('error', `Secuencia «${o.name}» interrumpida. ${message}`)
          this.update({ state: 'error', error: message })
          notify()
          throw new Error(message)
        }
        this.host.log('warn', `${message} Reintento ${attempt} de ${o.retries}`)
        await this.host.execute({ type: 'closeWindow' }).catch(() => {})
        await this.sleep(o.retryDelayMs, token)
      }
    }
  }

  private async once (steps: Step[], token: number, attempt: number, notify: () => void) {
    // Lo que ocurra desde la última acción cuenta como su resultado, aunque llegue antes de empezar a esperarlo.
    const s = { target: null as Entity | null, mark: this.host.worldChanges, chat: [] as string[] }
    const bot = this.host.bot
    const onMessage = (m: any) => { s.chat.push(String(m)); if (s.chat.length > 50) s.chat.shift() }
    bot?.on('message', onMessage)
    try {
      for (const [i, step] of steps.entries()) {
        this.update({ step: i + 1, label: describeStep(step), attempt })
        notify()
        if (['interactEntity', 'clickItem', 'useHotbar', 'command', 'interactBlock'].includes(step.type)) { s.mark = this.host.worldChanges; s.chat = [] }
        const detail = await this.step(step, s, token)
        this.check(token)
        this.host.log('info', `${i + 1}/${steps.length}: ${describeStep(step)}${detail ? `. ${detail}` : ''}`)
      }
    } finally { bot?.removeListener('message', onMessage) }
  }

  private check (token: number): Bot {
    if (token !== this.token) throw new Cancelled()
    const bot = this.host.bot
    if (!bot) throw new Error('El bot se desconectó')
    return bot
  }

  private async sleep (ms: number, token: number) {
    const end = Date.now() + ms
    while (Date.now() < end) {
      await new Promise(r => setTimeout(r, Math.min(POLL, end - Date.now())))
      this.check(token)
    }
  }

  private async until<T> (what: string, seconds: number, token: number, fn: (bot: Bot) => T | null | undefined | false): Promise<T> {
    const end = Date.now() + seconds * 1000
    for (;;) {
      const v = fn(this.check(token))
      if (v) return v
      if (Date.now() >= end) throw new Error(`${what} (${seconds} s)`)
      await new Promise(r => setTimeout(r, POLL))
    }
  }

  private async act (a: BotAction) {
    const r = await this.host.execute(a)
    if (r.outcome === 'rejected') throw new Error(r.message)
    return r.message
  }

  private async step (a: Step, s: { target: Entity | null; mark: number; chat: string[] }, token: number): Promise<string | void> {
    /** La entidad pudo reaparecer con otro objeto al recargar la zona. */
    const target = (): Entity => {
      const e = s.target && this.check(token).entities[s.target.id]
      if (!e) throw new Error(s.target ? 'El NPC ya no está cerca' : 'Falta un paso «Buscar un NPC» antes de este')
      return e
    }
    switch (a.type) {
      case 'waitLobby':
        await this.until('El bot no terminó de entrar', 120, token, b => b.entity && b.isAlive && b.blockAt(b.entity.position))
        await this.sleep(a.seconds * 1000, token)
        await this.until('El login del servidor no terminó', 60, token, () => !this.host.loginPending)
        return
      case 'wait': return this.sleep(a.seconds * 1000, token)
      case 'find':
        s.target = await this.until(`No apareció «${a.name || a.entityType}»`, a.timeout, token, b => b.entity && findEntity(b, a))
        return `Encontrado a ${s.target.position.distanceTo(this.check(token).entity.position).toFixed(1)} bloques`
      case 'approach': return this.act({ type: 'walkToEntity', id: target().id, distance: a.distance, timeout: a.timeout })
      case 'lookEntity': return this.act({ type: 'lookAtEntity', id: target().id })
      case 'interactEntity': {
        const e = target(); const bot = this.check(token)
        if (entityReach(bot, e) > ENTITY_REACH) await this.act({ type: 'walkToEntity', id: e.id, distance: 2, timeout: 30 })
        return this.act({ type: 'interactEntity', id: e.id })
      }
      case 'waitMenu': {
        const w = await this.until(a.title ? `No se abrió el menú «${a.title}»` : 'No se abrió ningún menú', a.timeout, token,
          b => b.currentWindow && (!a.title.trim() || nameMatches(menuTitle(b, b.currentWindow), a.title)) && b.currentWindow)
        return `Abierto: ${menuTitle(this.check(token), w)}`
      }
      case 'clickItem': {
        // Los menús suelen completarse unos instantes después de abrirse.
        const slot = await this.until(a.by === 'name' ? `El menú no tiene «${a.name}»` : `El slot ${a.slot} está vacío`, a.timeout, token, b => {
          const w: any = b.currentWindow
          if (!w) return null
          if (a.by === 'slot') return w.slots[a.slot] ? { n: a.slot } : null
          const n = w.slots.slice(0, w.inventoryStart).findIndex((it: any) => { const v = itemView(it, b); return v && nameMatches(v.customName ?? v.displayName, a.name) })
          return n < 0 ? null : { n }
        })
        return this.act({ type: 'clickWindow', slot: slot.n, button: a.button })
      }
      case 'closeMenu': return this.check(token).currentWindow ? this.act({ type: 'closeWindow' }) : undefined
      case 'waitServer':
        await this.until('No hubo ingreso a otra modalidad', a.timeout, token, b => this.host.worldChanges > s.mark && b.entity && b.isAlive)
        return this.sleep(1000, token)
      case 'useHotbar': {
        const slot = await this.until(a.by === 'name' ? `La hotbar no tiene «${a.name}»` : `El slot ${a.slot + 1} de la hotbar está vacío`, a.timeout, token, b => {
          const n = a.by === 'slot' ? (b.inventory.slots[36 + a.slot] ? a.slot : -1)
            : b.inventory.slots.slice(36, 45).findIndex(it => { const v = itemView(it, b); return v && nameMatches(v.customName ?? v.displayName, a.name) })
          return n < 0 ? null : { n }
        })
        return this.act({ type: 'useHotbar', slot: slot.n })
      }
      case 'command': return this.act({ type: 'chat', text: a.text })
      case 'waitChat': { await this.until(`No llegó «${a.text}»`, a.timeout, token, () => s.chat.some(t => nameMatches(t, a.text))); return }
      case 'walkTo': return this.act({ type: 'walkTo', x: a.x, y: a.y, z: a.z, timeout: a.timeout })
      case 'look': return this.act({ type: 'look', yaw: a.yaw, pitch: a.pitch })
      case 'interactBlock': return this.act({ type: 'interactBlock', x: Math.floor(a.x), y: Math.floor(a.y), z: Math.floor(a.z) })
    }
  }
}
