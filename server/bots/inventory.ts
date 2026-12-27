import type { Bot } from 'mineflayer'
import { toMotd, toPlain } from './text.ts'
import type { InventoryView, ItemView } from '../../shared/types.ts'

const plain = (v: any): string | null => {
  if (v == null) return null
  if (typeof v === 'string') { try { return plain(JSON.parse(v)) } catch { return v } }
  if (typeof v !== 'object') return String(v)
  if ('type' in v && 'value' in v) return plain(v.value)
  const own = plain(v.text ?? v[''] ?? v.translate) ?? ''
  const extra = Array.isArray(v.extra) ? v.extra.map(plain).join('') : ''
  return own + extra || null
}

const loreLines = (v: any): any[] => Array.isArray(v) ? v : Array.isArray(v?.value?.value) ? v.value.value : v ? [v] : []

/** Los menús usan cabezas con skin como iconos: la textura viaja codificada dentro del ítem. */
function headTexture (item: any): string | null {
  if (item.name !== 'player_head') return null
  try {
    const encoded = item.componentMap?.get('profile')?.data?.properties?.find((p: any) => p.name === 'textures')?.value
      ?? item.nbt?.value?.SkullOwner?.value?.Properties?.value?.textures?.value?.value?.[0]?.Value?.value
    const url: string = JSON.parse(Buffer.from(encoded, 'base64').toString()).textures.SKIN.url
    return /^https?:\/\/textures\.minecraft\.net\/texture\/([0-9a-f]{20,80})$/.exec(url)?.[1] ?? null
  } catch { return null }
}

export function itemView (item: any, bot: Bot, slot = item?.slot): ItemView | null {
  if (!item) return null
  let used: number | null = null; let enchants: ItemView['enchants'] = []; let customName: string | null = null
  let nameMotd: string | null = null; let lore: string[] = []
  try { lore = loreLines(item.customLore).map(l => toMotd(bot, l)) } catch { /* descripción con formato desconocido */ }
  try { used = item.durabilityUsed ?? 0 } catch { /* el ítem no tiene durabilidad */ }
  try { customName = toPlain(bot, item.customName ?? item.componentMap?.get('item_name')?.data) || null; if (customName) nameMotd = toMotd(bot, item.customName ?? item.componentMap?.get('item_name')?.data) } catch { /* nombre con formato desconocido */ }
  try {
    const raw = item.enchants
    const list: any[] = Array.isArray(raw) ? raw : raw?.enchantments ?? []
    enchants = list.map(e => ({
      name: String(e.name ?? (bot.registry as any).enchantments?.[e.id]?.name ?? e.id),
      level: Number(e.lvl ?? e.level ?? 1)
    }))
  } catch { /* encantamientos con formato desconocido */ }
  const max: number | null = item.maxDurability ?? null
  return {
    slot, name: item.name, displayName: item.displayName, customName, count: item.count, stackSize: item.stackSize,
    maxDurability: max, durabilityLeft: max ? max - (used ?? 0) : null, enchants, nameMotd, lore, head: headTexture(item)
  }
}

/** Los contenedores sin nombre propio llegan como clave de traducción («container.chest»). */
function containerTitle (title: string | null | undefined, bot: Bot) {
  const language = (bot.registry as unknown as { language?: Record<string, string> }).language
  return (title && language?.[title]) || title || 'Contenedor'
}

export const menuTitle = (bot: Bot, w: any) => containerTitle(plain(w.title), bot)

export function inventoryView (bot: Bot | null): InventoryView {
  if (!bot?.inventory) return { available: false, version: null, selectedHotbar: null, slots: [], container: null }
  const slots = Array.from({ length: 46 }, (_, i) => itemView(bot.inventory.slots[i], bot, i))
  const w: any = bot.currentWindow
  return {
    available: true, version: bot.version, selectedHotbar: bot.quickBarSlot ?? null, slots,
    container: w
      ? { title: menuTitle(bot, w), cursor: itemView(w.selectedItem, bot), titleMotd: toMotd(bot, w.title), type: String(w.type), inventoryStart: w.inventoryStart, slots: Array.from(w.slots as any[], (it, i) => itemView(it, bot, i)) }
      : null
  }
}
