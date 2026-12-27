import type { Bot } from 'mineflayer'
import type { BotAction } from '../../shared/schemas.ts'
import { AUTH_COMMAND, MAX_STEPS, nameMatches, plainName, STEP_INFO, type Step } from '../../shared/sequences.ts'
import type { RecordingView } from '../../shared/types.ts'
import { listEntities } from './entities.ts'
import { itemView, menuTitle } from './inventory.ts'

type Find = Extract<Step, { type: 'find' }>
const MAX_PAUSE = 5

/** Convierte lo que se hace desde el navegador en pasos que funcionan en otra conexión, sin depender de IDs. */
export class ActionRecorder {
  private steps: Step[] = [STEP_INFO.waitLobby.make()]
  private active = true
  private lastAt = Date.now()
  private position: { x: number; y: number; z: number } | null = null
  private walkedByHand = false
  /** Aviso para mostrar junto a la grabación. */
  private notice: string | null = null

  get recording () { return this.active }
  view (): RecordingView { return { active: this.active, steps: this.steps, notice: this.notice } }
  finish () { this.active = false }
  moved () { this.walkedByHand = true }

  /** Llamar antes de ejecutar la acción. Devuelve cómo deshacer lo grabado si el servidor la rechaza. */
  before (bot: Bot, a: BotAction): () => void {
    if (!this.active) return () => {}
    const added = this.translate(bot, a)
    if (!added.length) return () => {}
    const pause = Math.min(MAX_PAUSE, Math.round((Date.now() - this.lastAt) / 500) / 2)
    const last = this.steps.at(-1)?.type
    if (pause >= 1 && last !== 'waitLobby' && last !== 'wait') added.unshift({ type: 'wait', seconds: pause })
    if (this.steps.length + added.length > MAX_STEPS) { this.finish(); this.notice = `La grabación terminó: el máximo es de ${MAX_STEPS} acciones.`; return () => {} }
    this.steps = [...this.steps, ...added]
    this.lastAt = Date.now()
    return () => { this.steps = this.steps.filter(s => !added.includes(s)) }
  }

  after (bot: Bot | null) {
    this.lastAt = Date.now()
    this.walkedByHand = false
    const p = bot?.entity?.position
    if (p) this.position = { x: p.x, y: p.y, z: p.z }
  }

  /** Lo que hizo el servidor: abrir un menú o cambiar de modalidad. */
  observe (step: Extract<Step, { type: 'waitMenu' | 'waitServer' }>) {
    if (!this.active || this.steps.length < 2 || this.steps.length >= MAX_STEPS) return
    const last = this.steps.at(-1)!
    if (last.type === 'waitServer' && step.type === 'waitServer') return
    // Un menú que cambia al elegir un objeto también debe esperarse.
    this.steps = [...this.steps, step]
    this.lastAt = Date.now()
    if (step.type === 'waitServer') { this.position = null; this.walkedByHand = false }
  }

  private translate (bot: Bot, a: BotAction): Step[] {
    const out: Step[] = []
    const p = bot.entity.position
    const far = this.walkedByHand && (!this.position || Math.hypot(p.x - this.position.x, p.y - this.position.y, p.z - this.position.z) > 1.5)
    // Lo caminado con WASD se resume en su punto de llegada.
    const arrive = () => { if (far) out.push({ ...STEP_INFO.walkTo.make(), x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) } as Step) }
    switch (a.type) {
      case 'walkToEntity': case 'lookAtEntity': case 'interactEntity': {
        const find = this.find(bot, a.id)
        if (!find) return []
        const from = this.steps.findLastIndex(s => s.type === 'waitServer')
        const known = this.steps.findLastIndex(s => s.type === 'find')
        const same = known > from && (this.steps[known] as Find).name === find.name && (this.steps[known] as Find).entityType === find.entityType
        if (!same) out.push(find)
        if (a.type === 'lookAtEntity') out.push({ type: 'lookEntity' })
        else {
          const near = same && this.steps.slice(known).some(s => s.type === 'approach') && !far
          if (!near) out.push(STEP_INFO.approach.make())
          if (a.type === 'interactEntity') out.push({ type: 'interactEntity' })
        }
        return out
      }
      case 'clickWindow': {
        const w: any = bot.currentWindow
        if (!w) return []
        const label = (it: any) => { const v = itemView(it, bot); return v ? plainName(v.customName ?? v.displayName) : '' }
        const name = label(w.slots[a.slot])
        const unique = !!name && a.slot < w.inventoryStart && w.slots.slice(0, w.inventoryStart).filter((it: any) => label(it).includes(name)).length === 1
        const v = itemView(w.slots[a.slot], bot)
        return [{ type: 'clickItem', by: unique ? 'name' : 'slot', name: (v?.customName ?? v?.displayName ?? '').slice(0, 100), slot: a.slot, button: a.button, timeout: 10 }]
      }
      case 'closeWindow': return [{ type: 'closeMenu' }]
      case 'useHotbar': case 'useItem': {
        arrive()
        const slot = a.type === 'useHotbar' ? a.slot : bot.quickBarSlot
        const v = itemView(bot.inventory.slots[36 + slot], bot)
        // Con nombre propio sobrevive a que la lobby cambie el objeto de lugar.
        return [...out, { type: 'useHotbar', by: v?.customName ? 'name' : 'slot', name: (v?.customName ?? '').slice(0, 100), slot, timeout: 10 }]
      }
      case 'chat':
        if (AUTH_COMMAND.test(a.text)) { this.notice = 'El login no se graba, para no guardar la contraseña sin cifrar. Activá Login del servidor en Configuration.'; return [] }
        return [{ type: 'command', text: a.text }]
      case 'walkTo': return [{ type: 'walkTo', x: a.x, y: a.y, z: a.z, timeout: a.timeout }]
      case 'look': return [{ type: 'look', yaw: Math.max(-180, Math.min(180, a.yaw)), pitch: a.pitch }]
      case 'interactBlock': arrive(); return [...out, { type: 'interactBlock', x: a.x, y: a.y, z: a.z }]
      default: return []
    }
  }

  private find (bot: Bot, id: number): Find | null {
    const e = listEntities(bot).find(v => v.id === id)
    if (!e) return null
    // Los renglones con números suelen ser contadores de jugadores, que cambian.
    const label = e.labels.find(l => !/\d/.test(l)) ?? e.labels[0]
    const name = (label ?? e.name).slice(0, 100)
    return { type: 'find', name, entityType: e.type, near: e.position, timeout: 20 }
  }
}

/** Lo mismo que se hace sobre un bot, dicho de forma que sirva para otro: sin IDs, y con el menú que tiene que estar abierto. */
export function portableSteps (bot: Bot, a: BotAction): Step[] {
  const recorder = new ActionRecorder()
  recorder.before(bot, a)
  const steps = recorder.view().steps.slice(1)
  for (const s of steps) {
    // Un número en el nombre suele ser un contador que cambia de un bot a otro: ahí es más firme el slot.
    if ((s.type === 'clickItem' || s.type === 'useHotbar') && /\d/.test(s.name)) s.by = 'slot'
  }
  if (a.type === 'useHotbar') steps.unshift({ type: 'closeMenu' })
  if (a.type === 'clickWindow' && steps.length) {
    const wait = menuStep(bot, bot.currentWindow)
    if (/\d/.test(wait.title) || nameMatches(wait.title, bot.username)) wait.title = ''
    steps.unshift(wait)
  }
  return steps
}

export const menuStep = (bot: Bot, w: any): Extract<Step, { type: 'waitMenu' }> => ({ type: 'waitMenu', title: menuTitle(bot, w).slice(0, 100), timeout: 10 })
