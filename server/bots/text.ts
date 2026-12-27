import type { Bot } from 'mineflayer'
import { createRequire } from 'node:module'
import { flattenReason } from './disconnect.ts'

const require = createRequire(import.meta.url)
const parsers = new WeakMap<object, any>()

/** Acepta cualquier formato de texto del protocolo: JSON, NBT o ChatMessage. */
function message (bot: Bot, raw: any): any {
  if (raw == null || raw === '') return null
  if (typeof raw.toMotd === 'function') return raw
  let Chat = parsers.get(bot.registry)
  if (!Chat) parsers.set(bot.registry, Chat = require('prismarine-chat')(bot.registry))
  if (typeof raw === 'string') { try { return new Chat(JSON.parse(raw)) } catch { return new Chat({ text: raw }) } }
  // Los textos simples llegan como NBT de tipo string, que prismarine-chat no siempre interpreta.
  if (raw.type === 'string' && typeof raw.value === 'string') return new Chat({ text: raw.value })
  return Chat.fromNotch(raw)
}
export function toPlain (bot: Bot, raw: unknown): string {
  try { return String(message(bot, raw) ?? '').replace(/§./g, '').trim() } catch { return flattenReason(raw) }
}
/** Texto con códigos § de color, que la interfaz sabe dibujar. */
export function toMotd (bot: Bot, raw: unknown): string {
  try { return message(bot, raw)?.toMotd().trim() ?? '' } catch { return flattenReason(raw) }
}
