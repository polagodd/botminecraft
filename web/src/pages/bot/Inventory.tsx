import { ArrowDownFromLine, Hand, PackageOpen, Shield, Shirt, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { BotAction } from '../../../../shared/schemas.ts'
import type { BotView, ItemView } from '../../../../shared/types.ts'
import { Texture } from '../../components/icons.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Empty, Panel } from '../../components/ui/layout.tsx'
import { ContextMenu, Tooltip, type MenuItem } from '../../components/ui/overlay.tsx'
import { useInventory } from '../../lib/hooks.ts'
import { useTarget } from '../../lib/target.ts'
import { cn, num } from '../../lib/utils.ts'

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
const pretty = (s: string) => s.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase())
const armorSlot = (name: string) => /helmet$|skull$|_head$|^carved_pumpkin$/.test(name) ? 'head' : /chestplate$|^elytra$/.test(name) ? 'torso' : /leggings$/.test(name) ? 'legs' : /boots$/.test(name) ? 'feet' : null

function ItemInfo ({ item: i }: { item: ItemView }) {
  return <div className='space-y-0.5'><p className='text-[13px] font-medium'>{i.customName ?? i.displayName}</p>{i.customName && <p className='text-soft'>{i.displayName}</p>}{i.enchants.map(e => <p key={e.name} className='text-[#a99bf5]'>{pretty(e.name)} {ROMAN[e.level] ?? e.level}</p>)}{i.maxDurability && <p className='nums text-soft'>Durabilidad {num(i.durabilityLeft)} de {num(i.maxDurability)}</p>}<p className='nums text-faint'>{i.count} de {i.stackSize}, slot {i.slot}</p></div>
}

export default function Inventory ({ bot }: { bot: BotView }) {
  const { act } = useTarget(bot)
  const online = bot.live.status === 'online'
  const inv = useInventory(bot)
  const [picked, setPicked] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => setPicked(null), [online])
  if (!online || !inv?.available) return <Empty icon={PackageOpen} title='Inventario no disponible' body='Iniciá el bot para ver y mover sus ítems en tiempo real.' />

  const c = inv.container
  const disabled = busy || !bot.live.alive
  // Con un contenedor abierto, el protocolo numera los slots propios a continuación de los del contenedor.
  const toWindow = (own: number) => c ? own - 9 + c.inventoryStart : own
  const slots = c ? c.slots : inv.slots
  const run = async (a: BotAction) => { setBusy(true); await act(a); setBusy(false) }
  const move = (from: number, to: number) => { setPicked(null); if (from !== to && slots[from]) void run({ type: 'moveItem', from, to }) }

  const renderSlot = (w: number, opts: { ghost?: 'armor' | 'shield'; hotbar?: number; label: string; locked?: boolean }) => {
    const item = opts.locked ? inv.slots[w] ?? null : slots[w] ?? null
    const own = c ? w - c.inventoryStart + 9 : w
    const armor = item && armorSlot(item.name)
    const menu: MenuItem[] = !item || opts.locked || disabled
      ? []
      : [
          ...(c ? [] : [
              { label: 'Sostener en la mano', icon: <Hand />, onSelect: () => void run({ type: 'equipItem', slot: w, destination: 'hand' }) },
              ...(armor && w > 8 ? [{ label: 'Ponerse', icon: <Shirt />, onSelect: () => void run({ type: 'equipItem', slot: w, destination: armor }) }] : []),
              ...(w !== 45 ? [{ label: 'Pasar a la mano secundaria', icon: <Shield />, onSelect: () => void run({ type: 'equipItem', slot: w, destination: 'off-hand' }) }] : []),
              'separator' as const
            ]),
          { label: 'Soltar uno', icon: <ArrowDownFromLine />, onSelect: () => void run({ type: 'dropItem', slot: w, all: false }) },
          { label: `Soltar todo (${item.count})`, icon: <ArrowDownFromLine />, onSelect: () => void run({ type: 'dropItem', slot: w, all: true }), danger: true }
        ]
    const ratio = item?.maxDurability ? item.durabilityLeft! / item.maxDurability : 1
    const button = (
      <button type='button' disabled={disabled || opts.locked} data-active={picked === w && !opts.locked} data-over={over === w && !opts.locked}
        aria-label={`${opts.label}: ${item ? `${item.count} ${item.customName ?? item.displayName}` : 'vacío'}`} draggable={!!item && !disabled && !opts.locked}
        className={cn('slot relative grid size-12 place-items-center max-sm:size-[8.6vw]', opts.hotbar !== undefined && opts.hotbar === inv.selectedHotbar && 'outline-2 outline-offset-0 outline-online')}
        onClick={() => { if (picked === null) { if (item) setPicked(w) } else move(picked, w) }}
        onDoubleClick={() => { setPicked(null); if (opts.hotbar !== undefined) void run({ type: 'selectHotbar', slot: opts.hotbar }) }}
        onDragStart={e => { e.dataTransfer.setData('text/plain', String(w)); e.dataTransfer.effectAllowed = 'move' }}
        onDragOver={e => { e.preventDefault(); setOver(w) }} onDragLeave={() => setOver(null)}
        onDrop={e => { e.preventDefault(); setOver(null); const from = Number(e.dataTransfer.getData('text/plain')); if (Number.isInteger(from)) move(from, w) }}>
        {item
          ? <><Texture name={item.name} version={inv.version} label={item.displayName} className='size-2/3' />
              {item.count > 1 && <span className='nums absolute right-1 bottom-0 text-[13px] font-semibold text-white [text-shadow:1px_1px_0_#000,-1px_-1px_0_#000,1px_-1px_0_#000,-1px_1px_0_#000]'>{item.count}</span>}
              {ratio < 1 && <span className='absolute inset-x-1.5 bottom-1 h-0.5 bg-black'><span className='block h-full' style={{ width: `${ratio * 100}%`, background: `hsl(${ratio * 120} 80% 50%)` }} /></span>}</>
          : opts.ghost && (opts.ghost === 'armor' ? <Shirt className='size-5 text-line-strong' /> : <Shield className='size-5 text-line-strong' />)}
      </button>
    )
    return <div key={`${w}-${own}`}><ContextMenu items={menu}>{item ? <div><Tooltip text={<ItemInfo item={item} />}>{button}</Tooltip></div> : button}</ContextMenu></div>
  }
  const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i)
  const grid = 'grid w-fit grid-cols-[repeat(9,auto)] gap-0.5'
  const chosen = picked !== null ? slots[picked] : null
  const held = inv.slots[36 + (inv.selectedHotbar ?? 0)]
  return (
    <div className='flex flex-wrap items-start gap-4'>
      <Panel title={c ? `Contenedor: ${c.title}` : 'Inventario'} actions={c && <Button size='sm' onClick={() => run({ type: 'closeWindow' })}><X />Cerrar</Button>}>
        <div className='max-w-full space-y-4 overflow-x-auto pb-1'>
          {c && <div className={grid}>{range(0, c.inventoryStart).map(w => renderSlot(w, { label: `Contenedor ${w + 1}` }))}</div>}
          <div className='flex gap-3 max-sm:flex-col'>
            <div className='grid h-fit w-fit gap-0.5 max-sm:grid-flow-col'>{['Casco', 'Pechera', 'Pantalones', 'Botas'].map((label, i) => renderSlot(5 + i, { ghost: 'armor', label, locked: !!c }))}</div>
            <div className='space-y-3'>
              <div className={grid}>{range(9, 27).map(s => renderSlot(toWindow(s), { label: `Slot ${s}` }))}</div>
              <div className={grid}>{range(36, 9).map((s, i) => renderSlot(toWindow(s), { label: `Hotbar ${i + 1}`, hotbar: i }))}</div>
            </div>
            <div className='self-end max-sm:self-start'>{renderSlot(45, { ghost: 'shield', label: 'Mano secundaria', locked: !!c })}</div>
          </div>
        </div>
      </Panel>
      <Panel title={chosen ? chosen.customName ?? chosen.displayName : 'En la mano'} className='w-full max-w-sm min-w-64 flex-1'>
        {chosen
          ? <div className='space-y-3'><p className='text-soft'>Elegí el slot de destino. Si está ocupado, los ítems se intercambian.</p><div className='text-xs'><ItemInfo item={chosen} /></div><Button size='sm' onClick={() => setPicked(null)}>Cancelar selección</Button></div>
          : <div className='space-y-3'>
              {held ? <div className='flex items-center gap-3'><Texture name={held.name} version={inv.version} className='size-10' /><div className='text-xs'><ItemInfo item={held} /></div></div> : <p className='text-soft'>El bot no sostiene nada.</p>}
              <div className='flex flex-wrap gap-2'><Button size='sm' disabled={!held || disabled || !!c} onClick={() => run({ type: 'useItem' })}>Usar ítem</Button></div>
              <p className='text-[13px] text-faint'>Arrastrá un ítem o hacé clic en origen y destino. Doble clic en la hotbar la selecciona. Clic derecho para equipar o soltar.</p>
            </div>}
      </Panel>
    </div>
  )
}
