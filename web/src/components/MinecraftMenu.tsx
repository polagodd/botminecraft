import { X } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { BotView, InventoryView, ItemView } from '../../../shared/types.ts'
import { useTarget } from '../lib/target.ts'
import { cn } from '../lib/utils.ts'
import { HeadTexture, MinecraftText, Texture } from './icons.tsx'

export const ItemIcon = ({ item, version, className }: { item: ItemView; version: string | null; className?: string }) => item.head
  ? <HeadTexture hash={item.head} label={item.displayName} className={className} />
  : <Texture name={item.name} version={version} label={item.displayName} className={className} />

export const ItemCount = ({ n }: { n: number }) => n > 1 ? <span className='nums pointer-events-none absolute right-1 bottom-0 text-[13px] font-semibold text-white [text-shadow:1px_1px_0_#000,-1px_-1px_0_#000,1px_-1px_0_#000,-1px_1px_0_#000]'>{n}</span> : null

/** Las filas por contenedor siguen el dibujo del juego: 9 columnas salvo dispensadores, tolvas y mesas. */
const columns = (c: NonNullable<InventoryView['container']>) => c.type.includes('3x3') ? 3 : c.inventoryStart < 9 ? c.inventoryStart || 1 : 9

export function MinecraftMenu ({ bot, inv, container: c }: { bot: BotView; inv: InventoryView; container: NonNullable<InventoryView['container']> }) {
  const { act } = useTarget(bot)
  const [tip, setTip] = useState<{ slot: number; x: number; y: number } | null>(null)
  const click = async (slot: number, button: 'left' | 'right') => {
    await act({ type: 'clickWindow', slot, button }, true)
  }
  const close = () => act({ type: 'closeWindow' }, true)
  const slot = (n: number) => {
    const item = c.slots[n] ?? null
    return (
      <button key={n} type='button' disabled={!bot.live.alive} aria-label={`Slot ${n}: ${item ? `${item.count} ${item.customName ?? item.displayName}` : 'vacío'}`}
        className='mc-slot relative grid size-11 place-items-center max-sm:size-[8.6vw]'
        onClick={() => click(n, 'left')} onContextMenu={e => { e.preventDefault(); void click(n, 'right') }}
        onPointerMove={e => setTip({ slot: n, x: e.clientX, y: e.clientY })} onPointerLeave={() => setTip(null)}
        onFocus={e => { if (e.currentTarget.matches(':focus-visible')) { const r = e.currentTarget.getBoundingClientRect(); setTip({ slot: n, x: r.right, y: r.top }) } }} onBlur={() => setTip(null)}>
        {item && <><ItemIcon item={item} version={inv.version} className='size-8 max-sm:size-[6vw]' /><ItemCount n={item.count} /></>}
      </button>
    )
  }
  const range = (from: number, n: number) => Array.from({ length: Math.max(0, Math.min(n, c.slots.length - from)) }, (_, i) => from + i)
  const hovered = tip && c.slots[tip.slot]
  return (
    <div className='space-y-2'>
      <div className='mc-window w-fit max-w-full overflow-x-auto p-3'>
        <div className='mb-1.5 flex items-center justify-between gap-4'>
          <h3 className='text-[15px] font-medium'><MinecraftText text={c.titleMotd || c.title} base='#404040' menu /></h3>
          <button type='button' aria-label='Cerrar menú' title='Cerrar menú' onClick={close} className='mc-slot grid size-7 shrink-0 place-items-center text-white'><X className='size-4' /></button>
        </div>
        <div className={cn('grid w-fit')} style={{ gridTemplateColumns: `repeat(${columns(c)}, auto)` }}>{range(0, c.inventoryStart).map(slot)}</div>
        <p className='mt-3 mb-1 text-[13px]'>Inventario</p>
        <div className='grid w-fit grid-cols-[repeat(9,auto)]'>{range(c.inventoryStart, 27).map(slot)}</div>
        <div className='mt-2 grid w-fit grid-cols-[repeat(9,auto)]'>{range(c.inventoryStart + 27, 9).map(slot)}</div>
      </div>
      {c.cursor && <p className='flex items-center gap-2 text-[13px] text-soft'><ItemIcon item={c.cursor} version={inv.version} className='size-5' />El bot sostiene {c.cursor.count} {c.cursor.customName ?? c.cursor.displayName} con el cursor.</p>}
      {hovered && tip && createPortal(
        <div role='tooltip' className='mc-tooltip pointer-events-none fixed z-[90] w-max max-w-80 px-2 py-1.5 text-[13px]'
          style={{ ...(tip.x > innerWidth / 2 ? { right: innerWidth - tip.x + 14 } : { left: tip.x + 14 }), ...(tip.y > innerHeight / 2 ? { bottom: innerHeight - tip.y + 6 } : { top: tip.y + 6 }) }}>
          <p className='font-medium'><MinecraftText text={hovered.nameMotd ?? hovered.displayName} base='#ffffff' /></p>
          {hovered.lore.map((l, i) => <p key={i} className='min-h-4'><MinecraftText text={l} base='#d86bdc' /></p>)}
          {hovered.enchants.map(e => <p key={e.name} className='text-[#c4c4cc]'>{e.name.replaceAll('_', ' ')} {e.level}</p>)}
          <p className='mt-1 text-xs text-[#8a8a94]'>Slot {tip.slot}</p>
        </div>, document.body)}
    </div>
  )
}
