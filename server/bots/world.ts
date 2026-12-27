import type { Bot } from 'mineflayer'
import { Vec3 } from 'vec3'
import type { ActionResult, WorldScan } from '../../shared/types.ts'
import { AppError } from '../utils/errors.ts'

export const REACH = 4.5
const INTERACTIVE = /(_bed$|^bed$|door$|_gate$|^fence_gate$|chest$|^barrel$|shulker_box$|button$|^lever$|furnace$|^smoker$|crafting_table$|anvil$|^hopper$|^dispenser$|^dropper$|^crafter$|^lectern$|^loom$|^stonecutter$|^grindstone$|^cartography_table$|^smithing_table$|^brewing_stand$|^enchanting_table$|^enchant_table$|^beacon$|^respawn_anchor$|^bell$|^repeater$|^comparator$|^note_block$|^jukebox$|_sign$|^composter$|^cake$)/
const AIR = new Set(['air', 'cave_air', 'void_air'])

export const eye = (bot: Bot) => bot.entity.position.offset(0, 1.62, 0)
/** Distancia del ojo al punto más cercano del bloque, como la mide el servidor. */
export function reachTo (bot: Bot, p: Vec3): number {
  const e = eye(bot)
  const c = (v: number, min: number) => Math.max(min, Math.min(v, min + 1))
  return e.distanceTo(new Vec3(c(e.x, p.x), c(e.y, p.y), c(e.z, p.z)))
}

export function scanWorld (bot: Bot, radius = 8): WorldScan {
  const o = bot.entity.position.floored()
  const grid: WorldScan['grid'] = []; const blocks: WorldScan['blocks'] = []
  const cursor = new Vec3(0, 0, 0)
  for (let dz = -radius; dz <= radius; dz++) {
    const row: WorldScan['grid'][number] = []
    for (let dx = -radius; dx <= radius; dx++) {
      let top: WorldScan['grid'][number][number] = null
      for (let dy = 3; dy >= -6; dy--) {
        cursor.set(o.x + dx, o.y + dy, o.z + dz)
        const b = bot.blockAt(cursor, false)
        if (!b || AIR.has(b.name)) continue
        // El techo por encima de la cabeza no tapa el mapa, pero sí se lista si es interactivo.
        if (!top && dy <= 1) top = { name: b.name, y: cursor.y }
        const interactive = INTERACTIVE.test(b.name)
        const distance = reachTo(bot, cursor)
        if (interactive || (dy >= -1 && dy <= 2 && distance <= REACH)) {
          blocks.push({ x: cursor.x, y: cursor.y, z: cursor.z, name: b.name, displayName: b.displayName, distance: Math.round(distance * 10) / 10, interactive, reachable: distance <= REACH })
        }
      }
      row.push(top)
    }
    grid.push(row)
  }
  blocks.sort((a, b) => Number(b.interactive) - Number(a.interactive) || a.distance - b.distance)
  return { center: { x: o.x, y: o.y, z: o.z }, radius, version: bot.version, grid, blocks: blocks.slice(0, 150) }
}

const REJECT_KEYS: Record<string, string> = {
  'block.minecraft.bed.too_far_away': 'La cama está demasiado lejos.',
  'block.minecraft.bed.obstructed': 'La cama está obstruida.',
  'block.minecraft.bed.occupied': 'La cama está ocupada.',
  'container.isLocked': 'El contenedor está bloqueado con llave.',
  'build.tooHigh': 'El servidor rechazó la acción por altura.'
}

/** Interactúa con un bloque y espera evidencia del servidor antes de darlo por aceptado. */
export async function interactBlock (bot: Bot, x: number, y: number, z: number): Promise<ActionResult> {
  const pos = new Vec3(x, y, z)
  const block = bot.blockAt(pos)
  if (!block) return { outcome: 'rejected', message: 'Ese bloque está fuera de la zona cargada.' }
  if (AIR.has(block.name)) return { outcome: 'rejected', message: 'No hay ningún bloque en esas coordenadas.' }
  const distance = reachTo(bot, pos)
  if (distance > REACH) return { outcome: 'rejected', message: `${block.displayName} está a ${distance.toFixed(1)} bloques; el alcance es ${REACH}.` }
  const isBed = bot.isABed(block)
  if (isBed && !/overworld/.test(bot.game.dimension)) {
    return { outcome: 'rejected', message: 'Acción cancelada: las camas explotan fuera del Overworld.' }
  }
  const before = block.stateId
  const keys = new Set<string>()
  let finish: (r: ActionResult) => void = () => {}
  const result = new Promise<ActionResult>(resolve => { finish = resolve })
  const onMessage = (msg: any) => {
    const key = msg?.translate
    if (typeof key !== 'string') return
    keys.add(key)
    if (key === 'block.minecraft.set_spawn') finish({ outcome: 'accepted', message: `Punto de reaparición establecido en la cama (${x}, ${y}, ${z}).` })
    else if (isBed && key === 'block.minecraft.bed.no_sleep') {
      // El servidor guarda el punto antes de comprobar la hora; sin set_spawn significa que ya era el actual.
      setTimeout(() => finish({ outcome: 'accepted', message: 'Esta cama ya era el punto de reaparición. Solo se puede dormir de noche.' }), 250)
    } else if (isBed && key === 'block.minecraft.bed.not_safe') finish({ outcome: 'accepted', message: 'Punto de reaparición guardado en la cama, pero hay monstruos cerca y no se puede dormir.' })
    else if (REJECT_KEYS[key]) finish({ outcome: 'rejected', message: REJECT_KEYS[key]! })
  }
  const onWindow = (w: any) => finish({ outcome: 'accepted', message: `${block.displayName} abierto (${w.slots.length - 36} slots).` })
  const onBlock = (_old: any, now: any) => {
    if (now?.position?.equals(pos) && now.stateId !== before) finish({ outcome: 'accepted', message: `${block.displayName} cambió de estado.` })
  }
  const onSleep = () => finish({ outcome: 'accepted', message: 'El bot está durmiendo; esta cama es su punto de reaparición.' })
  bot.on('message', onMessage); bot.on('windowOpen', onWindow); bot.on('blockUpdate', onBlock as any); bot.on('sleep', onSleep)
  const timer = setTimeout(() => finish({ outcome: 'unconfirmed', message: `Interacción enviada a ${block.displayName}, pero el servidor no confirmó ningún cambio.` }), 2500)
  try {
    await bot.activateBlock(block)
    return await result
  } finally {
    clearTimeout(timer)
    bot.off('message', onMessage); bot.off('windowOpen', onWindow); bot.off('blockUpdate', onBlock as any); bot.off('sleep', onSleep)
  }
}

export function requireBot (bot: Bot | null): Bot {
  if (!bot?.entity) throw new AppError(409, 'El bot no está conectado')
  return bot
}
