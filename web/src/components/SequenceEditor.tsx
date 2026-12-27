import { useQuery } from '@tanstack/react-query'
import { Reorder, useDragControls } from 'framer-motion'
import { ArrowDown, ArrowUp, Crosshair, GripVertical, Plus, X } from 'lucide-react'
import { MAX_STEPS, nameMatches, STEP_INFO, stepSchema, type Step, type StepType } from '../../../shared/sequences.ts'
import type { BotView, EntityView, ItemView } from '../../../shared/types.ts'
import { get } from '../lib/api.ts'
import { useInventory } from '../lib/hooks.ts'
import { NumberInput } from './PluginConfig.tsx'
import { Button } from './ui/button.tsx'
import { Input, Select } from './ui/form.tsx'
import { Menu } from './ui/overlay.tsx'

export interface Row { key: string; step: Step }
export const toRows = (steps: Step[]): Row[] => steps.map(step => ({ key: crypto.randomUUID(), step }))
export const stepErrors = (s: Step): string | null => {
  const r = stepSchema.safeParse(s)
  return r.success ? null : r.error.issues[0]!.message.startsWith('Invalid input') ? 'Completá los campos de esta acción' : r.error.issues[0]!.message
}
export const entityName = (e: EntityView) => e.labels.find(l => !/\d/.test(l)) ?? e.labels[0] ?? (e.name || e.typeName)
export const useEntities = (bot: BotView, enabled = true) => useQuery({ queryKey: ['entities', bot.id], queryFn: () => get<EntityView[]>(`/api/bots/${bot.id}/entities`), enabled: enabled && bot.live.status === 'online' && !!bot.live.position, refetchInterval: 1000, retry: false })

const TYPES = (Object.keys(STEP_INFO) as StepType[]).map(value => ({ value, label: STEP_INFO[value].label }))
const label = 'flex items-center gap-1.5 text-[13px] text-faint'

function StepRow ({ row, i, last, bot, entities, set, move, remove }: { row: Row; i: number; last: boolean; bot: BotView; entities: EntityView[]; set: (s: Step) => void; move: (by: number) => void; remove: () => void }) {
  const drag = useDragControls()
  const inv = useInventory(bot)
  const s = row.step as any
  const error = stepErrors(row.step)
  const current = bot.live.sequence?.state === 'running' && bot.live.sequence.step === i + 1
  const patch = (p: object) => set({ ...s, ...p })
  const num = (key: string, text: string, props: object = {}) => <label className={label}>{text}<NumberInput className='nums w-20' value={s[key]} onChange={n => patch({ [key]: n })} {...props} /></label>
  const text = (key: string, placeholder: string) => <Input aria-label={placeholder} placeholder={placeholder} className='min-w-44 flex-1' value={s[key]} onChange={e => patch({ [key]: e.target.value })} />
  const limit = () => num('timeout', 'Esperar hasta (s)', { min: 1, max: 600 })
  const pick = (title: string, items: { label: string; onSelect: () => void }[]) => !!items.length && <Menu items={items.slice(0, 14)}><Button size='sm' title={title}><Crosshair />Elegir</Button></Menu>
  const by = (items: { label: string; slot: number }[], slots: React.ReactNode) => <>
    <Select aria-label='Elegir por' className='w-32' value={s.by} onChange={v => patch({ by: v })} options={[{ value: 'name', label: 'Por nombre' }, { value: 'slot', label: 'Por slot' }]} />
    {s.by === 'name' ? text('name', 'Nombre del objeto') : slots}
    {pick('Elegir de lo que el bot tiene ahora', items.map(o => ({ label: `${o.label} (slot ${o.slot})`, onSelect: () => patch({ name: o.label, slot: o.slot }) })))}
  </>
  const xyz = <>{num('x', 'X')}{num('y', 'Y')}{num('z', 'Z')}{bot.live.position && <Button size='sm' onClick={() => { const p = bot.live.position!; patch({ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) }) }}>Posición actual</Button>}</>
  const items = (list: (ItemView | null)[]) => list.flatMap((it, n) => it ? [{ label: it.customName ?? it.displayName, slot: n }] : [])
  const fields = {
    waitLobby: () => num('seconds', 'Segundos extra', { min: 0, step: 0.5 }),
    find: () => <>
      {text('name', 'Nombre del NPC')}
      {pick('Elegir un NPC cercano', entities.filter(e => e.kind !== 'hologram').map(e => ({ label: `${entityName(e)} (${e.typeName}, ${e.distance} m)`, onSelect: () => patch({ name: e.labels.length || e.name ? entityName(e) : '', entityType: e.type, near: e.position }) })))}
      {s.entityType && <span className='flex items-center gap-1 rounded-md border bg-raised py-0.5 pr-0.5 pl-2 text-xs text-soft'>Tipo {s.entityType}<button type='button' aria-label='Aceptar cualquier tipo' title='Aceptar cualquier tipo' className='p-1 hover:text-ink' onClick={() => patch({ entityType: null })}><X className='size-3' /></button></span>}
      {limit()}
    </>,
    approach: () => <>{num('distance', 'Distancia (bloques)', { min: 1, max: 16, step: 0.5 })}{limit()}</>,
    waitMenu: () => <>{text('title', 'Título (opcional)')}{inv?.container && <Button size='sm' onClick={() => patch({ title: inv.container!.title })}>Usar el actual</Button>}{limit()}</>,
    clickItem: () => <>{by(inv?.container ? items(inv.container.slots.slice(0, inv.container.inventoryStart)) : [], num('slot', 'Slot', { min: 0, max: 200, title: 'El 0 es el primero, arriba a la izquierda' }))}
      <Select aria-label='Botón' className='w-36' value={s.button} onChange={v => patch({ button: v })} options={[{ value: 'left', label: 'Clic izquierdo' }, { value: 'right', label: 'Clic derecho' }]} />{limit()}</>,
    waitServer: limit,
    useHotbar: () => <>{by(items(inv?.slots.slice(36, 45) ?? []), <Select aria-label='Slot de la hotbar' className='w-24' value={String(s.slot)} onChange={v => patch({ slot: Number(v) })} options={Array.from({ length: 9 }, (_, n) => ({ value: String(n), label: String(n + 1) }))} />)}{limit()}</>,
    command: () => text('text', '/server survival'),
    wait: () => num('seconds', 'Segundos', { min: 0.1, step: 0.5 }),
    waitChat: () => <>{text('text', 'Texto que debe aparecer')}{limit()}</>,
    walkTo: () => <>{xyz}{limit()}</>,
    look: () => <>{num('yaw', 'Yaw', { min: -180, max: 180 })}{num('pitch', 'Pitch', { min: -90, max: 90 })}</>,
    interactBlock: () => xyz
  } as Partial<Record<StepType, () => React.ReactNode>>
  const orphan = row.step.type === 'find' && row.step.name.trim() && entities.length > 0 && !entities.some(e => [e.name, ...e.labels].some(n => n && nameMatches(n, s.name)))
  return (
    <Reorder.Item value={row} dragListener={false} dragControls={drag} className={`relative flex items-start gap-1.5 rounded-md border bg-canvas p-2 ${current ? 'border-online' : ''}`}>
      <button type='button' tabIndex={-1} aria-hidden className='grid size-9 shrink-0 cursor-grab touch-none place-items-center text-faint hover:text-ink active:cursor-grabbing' onPointerDown={e => drag.start(e)}><GripVertical className='size-4' /></button>
      <span className='nums grid h-9 w-5 shrink-0 place-items-center text-[13px] text-faint'>{i + 1}</span>
      <div className='min-w-0 flex-1 space-y-1'>
        <div className='flex flex-wrap items-center gap-2'>
          <Select aria-label='Tipo de acción' className='w-64 max-w-full' value={s.type} onChange={t => set(STEP_INFO[t as StepType].make())} options={TYPES} />
          {fields[row.step.type]?.()}
        </div>
        {error && <p className='text-xs text-danger'>{error}</p>}
        {orphan && <p className='text-xs text-wait'>Ahora no hay nadie cerca con ese nombre.</p>}
      </div>
      <div className='flex shrink-0 max-sm:flex-col'>
        <Button variant='ghost' size='icon' aria-label='Subir' disabled={!i} onClick={() => move(-1)}><ArrowUp /></Button>
        <Button variant='ghost' size='icon' aria-label='Bajar' disabled={last} onClick={() => move(1)}><ArrowDown /></Button>
        <Button variant='ghost' size='icon' aria-label='Eliminar acción' onClick={remove}><X /></Button>
      </div>
    </Reorder.Item>
  )
}

export function SequenceEditor ({ bot, rows, onChange }: { bot: BotView; rows: Row[]; onChange: (r: Row[]) => void }) {
  const { data: entities = [] } = useEntities(bot)
  const move = (i: number, by: number) => { const v = [...rows]; const [x] = v.splice(i, 1); v.splice(i + by, 0, x!); onChange(v) }
  return (
    <div className='space-y-2'>
      <Reorder.Group axis='y' values={rows} onReorder={onChange} className='space-y-2'>
        {rows.map((r, i) => <StepRow key={r.key} row={r} i={i} last={i === rows.length - 1} bot={bot} entities={entities} set={step => onChange(rows.map(x => x.key === r.key ? { ...x, step } : x))} move={by => move(i, by)} remove={() => onChange(rows.filter(x => x.key !== r.key))} />)}
      </Reorder.Group>
      {!rows.length && <p className='rounded-md border border-dashed px-4 py-6 text-center text-faint'>La secuencia está vacía. Agregá la primera acción.</p>}
      <Menu align='start' items={TYPES.map(t => ({ label: t.label, onSelect: () => onChange([...rows, ...toRows([STEP_INFO[t.value].make()])]) }))}><Button size='sm' disabled={rows.length >= MAX_STEPS}><Plus />Agregar acción</Button></Menu>
    </div>
  )
}
