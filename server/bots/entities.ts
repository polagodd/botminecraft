import type { Bot } from 'mineflayer'
import { createRequire } from 'node:module'
import type { Entity } from 'prismarine-entity'
import { Vec3 } from 'vec3'
import type { EntityKind, EntityView, Vec } from '../../shared/types.ts'
import { nameMatches } from '../../shared/sequences.ts'
import { eye } from './world.ts'
import { toMotd, toPlain } from './text.ts'

const require = createRequire(import.meta.url)
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder') as typeof import('mineflayer-pathfinder')

/** Alcance del clic derecho sobre entidades en supervivencia, medido hasta su contorno. */
export const ENTITY_REACH = 3
const RADIUS = 64

function metadata (bot: Bot, e: Entity, key: string): any {
  const keys: string[] | undefined = (bot.registry.entitiesByName[e.name ?? ''] as any)?.metadataKeys
  const i = keys?.indexOf(key) ?? -1
  return i < 0 ? undefined : (e.metadata as any)[i]
}
function size (bot: Bot, e: Entity) {
  if (e.name === 'interaction') return { width: Number(metadata(bot, e, 'width')) || 1, height: Number(metadata(bot, e, 'height')) || 1 }
  return { width: e.width || 0.5, height: e.height || 0.5 }
}
/** Distancia del ojo al punto más cercano del contorno de la entidad, como la mide el servidor. */
export function entityReach (bot: Bot, e: Entity) {
  const { width, height } = size(bot, e); const o = eye(bot); const p = e.position; const r = width / 2
  const c = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max))
  return o.distanceTo(new Vec3(c(o.x, p.x - r, p.x + r), c(o.y, p.y, p.y + height), c(o.z, p.z - r, p.z + r)))
}

function customName (bot: Bot, e: Entity): unknown {
  const text = e.name === 'text_display' ? metadata(bot, e, 'text') : undefined
  return text ?? (e.metadata as any)?.[2] ?? null
}

function kindOf (bot: Bot, e: Entity, named: boolean): EntityKind {
  if (e.type === 'player') {
    // Los NPC de Citizens y similares usan UUID versión 2 o no figuran en la lista de jugadores.
    const listed = e.username && bot.players[e.username]
    return !listed || e.uuid?.replaceAll('-', '')[12] === '2' ? 'npc' : 'player'
  }
  // Un soporte de armadura invisible es un renglón de texto; uno visible suele ser un personaje.
  if (named && (e.name === 'text_display' || (e.name === 'armor_stand' && (Number((e.metadata as any)?.[0]) & 0x20)))) return 'hologram'
  if (named && e.name === 'armor_stand') return 'npc'
  const living = ['mob', 'hostile', 'passive', 'animal', 'ambient', 'water_creature', 'living'].includes(e.type as string)
  if (living && named) return 'npc'
  if (living && e.name !== 'armor_stand') return 'mob'
  return 'object'
}

export function listEntities (bot: Bot): EntityView[] {
  const origin = bot.entity.position
  const near = Object.values(bot.entities).filter(e => e !== bot.entity && e.name && e.position && e.position.distanceTo(origin) <= RADIUS)
  const labels: { at: Vec; text: string }[] = []
  const out = near.map((e): EntityView => {
    const raw = customName(bot, e)
    const own = toPlain(bot, raw)
    const kind = kindOf(bot, e, !!own)
    if (kind === 'hologram') for (const line of own.split('\n')) if (line.trim()) labels.push({ at: e.position, text: line.trim() })
    return {
      id: e.id, kind, type: e.name!, typeName: e.displayName ?? e.name!, name: own || (e.type === 'player' ? e.username ?? '' : ''), nameMotd: own ? toMotd(bot, raw) : null, labels: [],
      position: { x: +e.position.x.toFixed(2), y: +e.position.y.toFixed(2), z: +e.position.z.toFixed(2) },
      distance: +e.position.distanceTo(origin).toFixed(1), reachable: entityReach(bot, e) <= ENTITY_REACH
    }
  })
  // Muchos lobbies escriben el nombre visible en hologramas flotando sobre el NPC.
  for (const v of out) {
    if (v.kind === 'hologram' || v.kind === 'player') continue
    const top = v.position.y + size(bot, bot.entities[v.id]!).height + 2.5
    v.labels = labels.filter(l => Math.hypot(l.at.x - v.position.x, l.at.z - v.position.z) < 0.8 && l.at.y >= v.position.y - 1 && l.at.y <= top)
      .sort((a, b) => b.at.y - a.at.y).map(l => l.text)
    if (v.labels.length) v.kind = 'npc'
  }
  return out.sort((a, b) => a.distance - b.distance).slice(0, 200)
}

/** Las entidades cambian de ID en cada conexión: se reconocen por nombre, tipo y cercanía al punto grabado. */
export function findEntity (bot: Bot, q: { name: string; entityType: string | null; near: Vec | null }): Entity | null {
  const name = q.name.trim()
  const matches = listEntities(bot).filter(e => name
    ? [e.name, ...e.labels].some(n => n && nameMatches(n, name)) && (!q.entityType || e.type === q.entityType)
    : e.type === q.entityType)
  const n = q.near
  const from = (e: EntityView) => n ? Math.hypot(e.position.x - n.x, e.position.y - n.y, e.position.z - n.z) : e.distance
  // Un holograma solo sirve si no hay detrás una entidad con la que interactuar.
  matches.sort((a, b) => Number(a.kind === 'hologram') - Number(b.kind === 'hologram') || from(a) - from(b))
  return matches[0] ? bot.entities[matches[0].id] ?? null : null
}

export const aimPoint = (bot: Bot, e: Entity) => e.position.offset(0, size(bot, e).height * 0.7, 0)

/** Mira a la entidad y envía los mismos dos paquetes que el clic derecho del juego. */
export async function rightClickEntity (bot: Bot, e: Entity) {
  const aim = aimPoint(bot, e)
  await bot.lookAt(aim, true)
  // El servidor recibe la orientación en el tick siguiente.
  await new Promise(r => setTimeout(r, 120))
  const d = aim.minus(e.position)
  const base = { target: e.id, sneaking: false, hand: 0 }
  const client = bot._client as any
  client.write('use_entity', { ...base, mouse: 2, x: d.x, y: d.y, z: d.z, location: d })
  client.write('use_entity', { ...base, mouse: 0, location: new Vec3(0, 0, 0) })
  bot.swingArm('right')
}

const prepared = new WeakSet<Bot>()
function prepare (bot: Bot) {
  if (prepared.has(bot)) return
  prepared.add(bot)
  bot.loadPlugin(pathfinder)
  const m = new Movements(bot)
  // En una lobby ajena el bot solo camina: nunca rompe ni coloca bloques.
  m.canDig = false
  m.allow1by1towers = false
  m.scafoldingBlocks = []
  bot.pathfinder.setMovements(m)
}

export interface WalkOptions { target: () => Vec | null; arrived: (stuck: boolean) => boolean; range: number; timeoutMs: number; cancelled: () => boolean }
/** Camina recalculando si el destino se mueve. Falla con un motivo legible. */
export async function walk (bot: Bot, o: WalkOptions) {
  prepare(bot)
  if (o.arrived(false)) return
  let goalAt: Vec | null = null
  let blocked = false
  let last = bot.entity.position.clone(); let movedAt = Date.now(); let goalSetAt = 0; let failures = 0
  const onPath = (r: { status: string }) => { blocked = r.status === 'noPath' || r.status === 'timeout' }
  bot.on('path_update' as any, onPath)
  const end = Date.now() + o.timeoutMs
  try {
    for (;;) {
      if (o.cancelled()) throw new Error('Caminata cancelada.')
      if (!bot.isAlive) throw new Error('El bot murió en el camino.')
      if (o.arrived(false)) return
      const to = o.target()
      if (!to) throw new Error('El destino desapareció.')
      const now = Date.now()
      if (now > end) throw new Error('No llegó a tiempo al destino.')
      if (bot.entity.position.distanceTo(last) > 0.15) { last = bot.entity.position.clone(); movedAt = now }
      const stuck = now - Math.max(movedAt, goalSetAt) > 2500
      // Un mostrador o una baranda puede impedir acercarse más, aunque ya se llegue con la mano.
      if (stuck && o.arrived(true)) return
      if (stuck && ++failures >= 3) throw new Error(blocked ? 'No hay un camino hasta el destino.' : 'El bot quedó trabado en el camino.')
      if (!goalAt || Math.hypot(goalAt.x - to.x, goalAt.y - to.y, goalAt.z - to.z) > 1 || stuck) {
        goalAt = { x: to.x, y: to.y, z: to.z }; goalSetAt = now
        bot.pathfinder.setGoal(new goals.GoalNear(Math.floor(to.x), Math.floor(to.y), Math.floor(to.z), o.range))
      }
      await new Promise(r => setTimeout(r, 100))
    }
  } finally {
    bot.removeListener('path_update' as any, onPath)
    bot.pathfinder.setGoal(null)
  }
}
