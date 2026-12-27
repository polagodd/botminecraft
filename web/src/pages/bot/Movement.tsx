import { useQuery } from '@tanstack/react-query'
import { ArrowBigDown, ArrowBigLeft, ArrowBigRight, ArrowBigUp, ChevronsUp, Gamepad2, MousePointerClick, OctagonX, RefreshCw, RotateCcw, RotateCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { ActionResult, BotView, ControlKey, PluginConfigMap, WorldScan } from '../../../../shared/types.ts'
import { Texture } from '../../components/icons.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Input } from '../../components/ui/form.tsx'
import { Data, Empty, Panel } from '../../components/ui/layout.tsx'
import { Tooltip } from '../../components/ui/overlay.tsx'
import { get } from '../../lib/api.ts'
import { useStore } from '../../lib/store.ts'
import { useTarget } from '../../lib/target.ts'
import { cn, num } from '../../lib/utils.ts'

const KEYMAP: Record<string, ControlKey> = { KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right', Space: 'jump', ShiftLeft: 'sneak', ControlLeft: 'sprint', KeyR: 'sprint' }
const cardinal = (yaw: number) => ['Sur (+Z)', 'Oeste (−X)', 'Norte (−Z)', 'Este (+X)'][((Math.round(yaw / 90) % 4) + 4) % 4]

function Controls ({ bot }: { bot: BotView }) {
  const [focused, setFocused] = useState(false)
  const held = useRef(new Set<ControlKey>())
  const pad = useRef<HTMLDivElement>(null)
  const { data: config } = useQuery({ queryKey: ['plugins', bot.id], queryFn: () => get<PluginConfigMap>(`/api/bots/${bot.id}/plugins`) })
  const step = Number(config?.movement?.config.lookStep ?? 15)
  const target = useTarget(bot)
  const anyAlive = useStore(s => !!target.group?.ids.some(i => s.bots[i]?.live.status === 'online' && s.bots[i]?.live.alive))
  const disabled = target.group ? !anyAlive : !bot.live.alive
  const hold = useCallback((key: ControlKey, state: boolean) => {
    if (held.current.has(key) === state) return
    if (state) held.current.add(key); else held.current.delete(key)
    target.control(key, state, () => held.current.delete(key))
  }, [target])
  const release = useCallback(() => { for (const k of [...held.current]) hold(k, false) }, [hold])
  const look = target.look

  useEffect(() => {
    const t = setInterval(() => { if (held.current.size) target.keep() }, 500)
    const hidden = () => { if (document.hidden) release() }
    window.addEventListener('blur', release); document.addEventListener('visibilitychange', hidden)
    return () => { clearInterval(t); window.removeEventListener('blur', release); document.removeEventListener('visibilitychange', hidden); release() }
  }, [target, release])

  const onKey = (down: boolean) => (e: React.KeyboardEvent) => {
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const control = KEYMAP[e.code]
    // Espacio sobre un botón enfocado ya funciona como clic.
    if (control && !(e.code === 'Space' && e.target !== pad.current)) { e.preventDefault(); if (!e.repeat) hold(control, down) }
    if (down && arrows[e.code]) { e.preventDefault(); look(...arrows[e.code]!) }
    if (down && e.code === 'Escape') { release(); pad.current?.blur() }
  }
  const active = (k: ControlKey) => bot.live.controls.includes(k)
  const HoldKey = (k: ControlKey, icon: ReactNode, label: string, key: string, wide?: boolean) => (
    <button key={k} type='button' disabled={disabled} aria-label={label} aria-pressed={active(k)} className={cn('flex h-13 touch-none flex-col items-center justify-center rounded-md border text-[13px] transition-colors select-none disabled:opacity-40 [&_svg]:size-5', wide ? 'px-4' : 'w-13', active(k) ? 'border-ink bg-ink text-black' : 'bg-raised hover:border-line-strong hover:bg-hover')}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); hold(k, true) }} onPointerUp={() => hold(k, false)} onPointerCancel={() => hold(k, false)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) hold(k, true) } }} onKeyUp={e => { if (e.key === 'Enter' || e.key === ' ') hold(k, false) }}>{icon}<span className={cn('text-[11px]', active(k) ? 'text-black/70' : 'text-faint')}>{key}</span></button>
  )
  const LookKey = (label: string, icon: ReactNode, y: number, p: number) => <Tooltip text={label}><Button className='size-13 [&_svg]:size-5' disabled={disabled} aria-label={label} onClick={() => look(y, p)}>{icon}</Button></Tooltip>
  return (
    <Panel title='Control manual' actions={<Button size='sm' variant='danger' disabled={disabled} onClick={() => { release(); void target.act({ type: 'stopMovement' }) }}><OctagonX />Detener</Button>}>
      <div ref={pad} tabIndex={0} role='application' aria-label='Panel de movimiento. Usá WASD para moverte y las flechas para mirar.' onKeyDown={onKey(true)} onKeyUp={onKey(false)}
        onFocus={() => setFocused(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) { setFocused(false); release() } }}
        className={cn('flex flex-wrap items-end gap-x-8 gap-y-4 rounded-md border border-dashed p-4 transition-colors', focused ? 'border-online' : 'border-line-strong')}>
        <p className={cn('w-full text-[13px]', focused ? 'text-online' : 'text-faint')}>{focused ? 'Teclado activo. Esc para salir.' : 'Hacé clic acá para usar el teclado.'}</p>
        <div className='grid w-fit grid-cols-3 gap-1.5'><span />{HoldKey('forward', <ArrowBigUp />, 'Adelante', 'W')}<span />{HoldKey('left', <ArrowBigLeft />, 'Izquierda', 'A')}{HoldKey('back', <ArrowBigDown />, 'Atrás', 'S')}{HoldKey('right', <ArrowBigRight />, 'Derecha', 'D')}</div>
        <div className='grid w-fit grid-cols-3 gap-1.5'><span />{LookKey('Mirar arriba (↑)', <ArrowBigUp />, 0, -step)}<span />{LookKey('Girar a la izquierda (←)', <RotateCcw />, -step, 0)}{LookKey('Mirar abajo (↓)', <ArrowBigDown />, 0, step)}{LookKey('Girar a la derecha (→)', <RotateCw />, step, 0)}</div>
        <div className='flex flex-wrap gap-1.5'>{HoldKey('jump', 'Saltar', 'Saltar', 'Espacio', true)}{HoldKey('sneak', 'Agacharse', 'Agacharse', 'Shift', true)}{HoldKey('sprint', <span className='flex items-center gap-1'><ChevronsUp />Sprint</span>, 'Sprint', 'R', true)}</div>
      </div>
      <dl className='mt-3'>
        <Data label='Posición' mono>{bot.live.position ? `${num(bot.live.position.x, 2)} / ${num(bot.live.position.y, 2)} / ${num(bot.live.position.z, 2)}` : '—'}</Data>
        <Data label='Mira hacia' mono>{bot.live.yaw === null ? '—' : `${cardinal(bot.live.yaw)}, ${num(bot.live.yaw, 1)}° / ${num(bot.live.pitch, 1)}°`}</Data>
      </dl>
    </Panel>
  )
}

type Target = { x: number; y: number; z: number }
function World ({ bot }: { bot: BotView }) {
  const { data, error, isFetching, refetch } = useQuery({ queryKey: ['world', bot.id], queryFn: () => get<WorldScan>(`/api/bots/${bot.id}/world`), refetchInterval: 3000 })
  const [target, setTarget] = useState<Target | null>(null)
  const { act } = useTarget(bot)
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<ActionResult | null>(null)
  const [busy, setBusy] = useState(false)
  if (!data) return <Panel title='Alrededores'><p className='text-soft'>{error ? error.message : 'Leyendo bloques…'}</p></Panel>
  const { center, radius } = data
  const same = (t: Target) => target && t.x === target.x && t.y === target.y && t.z === target.z
  const list = data.blocks.filter(b => !query || `${b.displayName} ${b.name}`.toLowerCase().includes(query.toLowerCase()))
  const interact = async (t: Target) => { setBusy(true); setTarget(t); setResult(await act({ type: 'interactBlock', ...t }, true)); setBusy(false); void refetch() }
  return (
    <Panel title='Alrededores' actions={<Button variant='ghost' size='icon' aria-label='Actualizar' onClick={() => refetch()}><RefreshCw className={isFetching ? 'animate-spin' : ''} /></Button>}>
      <div className='grid gap-5 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]'>
        <div>
          <div role='grid' aria-label='Mapa cenital' className='grid aspect-square overflow-hidden rounded-md border bg-canvas' style={{ gridTemplateColumns: `repeat(${radius * 2 + 1}, 1fr)` }}>
            {data.grid.flatMap((row, zi) => row.map((cell, xi) => {
              const x = center.x - radius + xi; const z = center.z - radius + zi; const here = xi === radius && zi === radius
              const special = data.blocks.find(b => b.interactive && b.x === x && b.z === z)
              const block = special ? { name: special.name, y: special.y } : cell
              const depth = block ? Math.max(0, center.y - 1 - block.y) : 0
              return <button key={`${x},${z}`} type='button' tabIndex={-1} disabled={!block} title={block ? `${special?.displayName ?? block.name.replaceAll('_', ' ')} (${x}, ${block.y}, ${z})` : undefined} onClick={() => { setResult(null); setTarget({ x, y: block!.y, z }) }}
                className={cn('relative aspect-square overflow-hidden', special && 'ring-1 ring-wait ring-inset', block && same({ x, y: block.y, z }) && 'z-10 outline-2 outline-white')}>
                {block && <Texture name={block.name} version={data.version} kind={special ? 'item' : 'block'} className={cn('size-full', /grass_block|leaves|vine|lily_pad/.test(block.name) && 'bg-[#6aa84f] mix-blend-normal')} />}
                {block && /grass_block|leaves|vine|lily_pad/.test(block.name) && <span className='absolute inset-0 bg-[#5d9c3f] mix-blend-multiply' />}
                {depth > 0 && <span className='absolute inset-0 bg-black' style={{ opacity: Math.min(0.75, depth * 0.15) }} />}
                {here && <span className='absolute inset-0 grid place-items-center'><svg viewBox='0 0 10 10' className='size-full drop-shadow' style={{ transform: `rotate(${(bot.live.yaw ?? 0) + 180}deg)` }}><path d='M5 1 8.5 9 5 7 1.5 9Z' fill='#fff' stroke='#000' strokeWidth='.7' /></svg></span>}
              </button>
            }))}
          </div>
          <p className='mt-2 text-[13px] text-faint'>Vista desde arriba con el norte hacia arriba. Clic en una celda para elegir ese bloque.</p>
        </div>
        <div className='flex min-w-0 flex-col gap-3'>
          <div className='flex flex-wrap items-end gap-2'>
            {(['x', 'y', 'z'] as const).map(k => <label key={k} className='flex flex-col gap-1 text-[13px] text-faint'>{k.toUpperCase()}<Input type='number' className='nums w-24' value={target?.[k] ?? ''} onChange={e => setTarget(t => ({ ...(t ?? center), [k]: Math.trunc(Number(e.target.value)) }))} /></label>)}
            <Button variant='primary' disabled={!target || busy || !bot.live.alive} onClick={() => target && interact(target)}><MousePointerClick />{busy ? 'Esperando al servidor…' : 'Interactuar'}</Button>
          </div>
          {result && <p role='status' className={cn('rounded-md border px-3 py-2', { accepted: 'border-online/40 bg-online/10', rejected: 'border-danger/40 bg-danger/10', unconfirmed: 'border-wait/40 bg-wait/10' }[result.outcome])}><span className='font-medium'>{{ accepted: 'Aceptado por el servidor. ', rejected: 'Rechazado. ', unconfirmed: 'Sin confirmación. ' }[result.outcome]}</span>{result.message}</p>}
          <Input type='search' aria-label='Filtrar bloques' placeholder='Filtrar: cama, puerta, cofre' value={query} onChange={e => setQuery(e.target.value)} />
          <ul className='max-h-72 overflow-y-auto rounded-md border'>
            {list.map(b => (
              <li key={`${b.x},${b.y},${b.z}`} className={cn('flex items-center gap-3 border-b px-3 py-1.5 last:border-0', same(b) && 'bg-hover')}>
                <Texture name={b.name} version={data.version} className='size-6 shrink-0' />
                <button type='button' className='min-w-0 flex-1 text-left' onClick={() => { setResult(null); setTarget({ x: b.x, y: b.y, z: b.z }) }}><span className='block truncate'>{b.displayName}</span><span className='nums block font-mono text-xs text-faint'>{b.x}, {b.y}, {b.z}</span></button>
                <span className={cn('nums text-[13px]', b.reachable ? 'text-soft' : 'text-faint')}>{num(b.distance, 1)} m</span>
                {b.interactive && <Button size='sm' disabled={!b.reachable || busy || !bot.live.alive} onClick={() => interact({ x: b.x, y: b.y, z: b.z })}>{b.reachable ? (/bed$/.test(b.name) ? 'Usar cama' : 'Interactuar') : 'Lejos'}</Button>}
              </li>
            ))}
            {!list.length && <li className='px-3 py-6 text-center text-faint'>Ningún bloque coincide.</li>}
          </ul>
        </div>
      </div>
    </Panel>
  )
}

export default function Movement ({ bot }: { bot: BotView }) {
  if (bot.live.status !== 'online') return <Empty icon={Gamepad2} title='El bot no está conectado' body='Inicialo para moverlo e interactuar con el mundo.' />
  const { group, patchPlugin } = useTarget(bot)
  const bots = useStore(s => s.bots)
  const enabled = (group ? group.ids.flatMap(i => bots[i] ?? []) : [bot]).every(b => b.live.plugins.find(p => p.id === 'movement')?.enabled)
  return (
    <div className='grid items-start gap-4 2xl:grid-cols-[26rem_minmax(0,1fr)]'>
      {enabled ? <Controls bot={bot} /> : <Panel title='Control manual'><p className='mb-3 text-soft'>El plugin Movement está desactivado {group ? 'en alguno de los bots elegidos' : 'para este bot'}.</p><Button variant='primary' onClick={() => patchPlugin('movement', { enabled: true }, 'Control manual activado')}>Activar Movement</Button></Panel>}
      <World bot={bot} />
    </div>
  )
}
