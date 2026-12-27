import { AnimatePresence, motion } from 'framer-motion'
import { Bot, Boxes, Drumstick, EllipsisVertical, Heart, LayoutGrid, List, Play, Plus, RotateCcw, Square, Terminal, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { STARTING_STATUSES, type BotView } from '../../../shared/types.ts'
import { bulk, BotControls, BotHead, Meter, displayUsername, StatusBadge, useBotMenu } from '../components/bot.tsx'
import { ResourceChart, StatsChart } from '../components/Charts.tsx'
import { Button } from '../components/ui/button.tsx'
import { Checkbox, Segmented } from '../components/ui/form.tsx'
import { Empty, PageHeader } from '../components/ui/layout.tsx'
import { confirm, ContextMenu, Menu, Tooltip } from '../components/ui/overlay.tsx'
import { useNow } from '../lib/hooks.ts'
import { saveSettings, useBotList, useStore } from '../lib/store.ts'
import { setExcluded } from '../lib/target.ts'
import { bytes, cn, coords, dimension, duration, num } from '../lib/utils.ts'

type Filter = 'all' | 'online' | 'offline' | 'starting' | 'error'
const FILTERS: Record<Filter, { label: string; dot: string; test: (b: BotView) => boolean }> = {
  all: { label: 'Total', dot: '', test: () => true },
  online: { label: 'Conectados', dot: 'bg-online', test: b => b.live.status === 'online' },
  offline: { label: 'Desconectados', dot: 'bg-faint', test: b => b.live.status === 'offline' || b.live.status === 'stopping' },
  starting: { label: 'Iniciando', dot: 'bg-wait', test: b => STARTING_STATUSES.includes(b.live.status) },
  error: { label: 'Con errores', dot: 'bg-danger', test: b => b.live.status === 'error' }
}

function Uptime ({ since }: { since: number | null }) { const now = useNow(); return <>{since ? duration(now - since) : '—'}</> }

function BotCard ({ bot: b, selected, onSelect }: { bot: BotView; selected: boolean; onSelect: (v: boolean) => void }) {
  const l = b.live; const menu = useBotMenu(b)
  const problem = l.microsoft ? 'Requiere iniciar sesión en Microsoft' : l.error && l.status !== 'online' ? l.error.message : l.status === 'online' ? null : l.detail
  const cell = 'min-w-0 [&>dd]:nums [&>dd]:truncate [&>dt]:text-xs [&>dt]:text-faint'
  return (
    <ContextMenu items={menu}>
      <article className={cn('flex flex-col rounded-lg border bg-panel transition-colors hover:border-line-strong', selected && 'border-ink/60 hover:border-ink/60')}>
        <div className='flex items-start gap-3 p-4 pb-3'>
          <Link to={`/bots/${b.id}`} tabIndex={-1}><BotHead bot={b} size={44} /></Link>
          <div className='min-w-0 flex-1'>
            <Link to={`/bots/${b.id}`} className='block truncate font-medium hover:underline'>{b.name}</Link>
            <p className='truncate text-[13px] text-faint'>{displayUsername(b)}</p>
            <StatusBadge bot={b} />
          </div>
          <Checkbox aria-label={`Seleccionar ${b.name}`} checked={selected} onCheckedChange={v => onSelect(v === true)} />
        </div>
        <div className='space-y-1.5 px-4'><Meter icon={Heart} value={l.health} color='#f2555a' label='Vida' /><Meter icon={Drumstick} value={l.food} color='#d08a4b' label='Hambre' /></div>
        <dl className='grid grid-cols-2 gap-x-4 gap-y-2.5 p-4 text-[13px]'>
          <div className={cell}><dt>Servidor</dt><dd title={`${b.target.host}:${b.target.port}`}>{b.target.serverName ?? b.target.host}</dd></div>
          <div className={cell}><dt>Versión</dt><dd>{l.gameVersion ?? (b.target.version === 'auto' ? 'Automática' : b.target.version)}</dd></div>
          <div className={cell}><dt>Coordenadas</dt><dd>{coords(l.position)}</dd></div>
          <div className={cell}><dt>Dimensión</dt><dd>{dimension(l.dimension)}</dd></div>
          <div className={cell}><dt>Ping</dt><dd>{l.ping === null ? '—' : `${l.ping} ms`}</dd></div>
          <div className={cell}><dt>Conectado hace</dt><dd><Uptime since={l.connectedAt} /></dd></div>
          <div className={cell}><dt>Muertes</dt><dd>{num(l.stats.deaths)}</dd></div>
          <div className={cell}><dt>Grupo</dt><dd>{b.group ?? '—'}</dd></div>
        </dl>
        {problem && <p className={cn('mx-4 mb-3 line-clamp-2 text-[13px]', l.status === 'error' ? 'text-danger' : 'text-wait')}>{problem}</p>}
        <div className='mt-auto flex items-center justify-between border-t p-2.5'>
          <BotControls bot={b} compact />
          <div className='flex'>
            <Tooltip text='Open console'><Button asChild variant='ghost' size='icon'><Link to={`/bots/${b.id}/console`} aria-label={`Consola de ${b.name}`}><Terminal /></Link></Button></Tooltip>
            <Menu items={menu}><Button variant='ghost' size='icon' aria-label={`Más acciones para ${b.name}`}><EllipsisVertical /></Button></Menu>
          </div>
        </div>
      </article>
    </ContextMenu>
  )
}

function BotRow ({ bot: b, selected, onSelect }: { bot: BotView; selected: boolean; onSelect: (v: boolean) => void }) {
  const l = b.live; const menu = useBotMenu(b)
  return (
    <ContextMenu items={menu}>
      <tr className={cn('border-t hover:bg-raised', selected && 'bg-raised')}>
        <td className='py-2 pl-4'><Checkbox aria-label={`Seleccionar ${b.name}`} checked={selected} onCheckedChange={v => onSelect(v === true)} /></td>
        <td className='px-3'><Link to={`/bots/${b.id}`} className='flex items-center gap-2.5'><BotHead bot={b} size={28} /><span className='min-w-0'><span className='block truncate font-medium'>{b.name}</span><span className='block truncate text-xs text-faint'>{displayUsername(b)}</span></span></Link></td>
        <td className='px-3'><StatusBadge bot={b} /></td>
        <td className='max-w-44 truncate px-3'>{b.target.serverName ?? b.target.host}</td>
        <td className='nums px-3'>{l.gameVersion ?? b.target.version}</td>
        <td className='nums px-3'>{l.health === null ? '—' : `${num(l.health, 1)} / ${num(l.food)}`}</td>
        <td className='nums px-3'>{coords(l.position)}</td>
        <td className='nums px-3'>{l.ping ?? '—'}</td>
        <td className='nums px-3'><Uptime since={l.connectedAt} /></td>
        <td className='nums px-3'>{num(l.stats.deaths)}</td>
        <td className='pr-3'><div className='flex justify-end gap-1'><BotControls bot={b} compact /><Menu items={menu}><Button variant='ghost' size='icon' aria-label={`Más acciones para ${b.name}`}><EllipsisVertical /></Button></Menu></div></td>
      </tr>
    </ContextMenu>
  )
}

export default function Dashboard ({ onCreate }: { onCreate: () => void }) {
  const bots = useBotList()
  const { system, settings } = useStore()
  const now = useNow()
  const nav = useNavigate()
  const [filter, setFilter] = useState<Filter>('all')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const visible = bots.filter(FILTERS[filter].test)
  const selected = visible.filter(b => picked.has(b.id)).map(b => b.id)
  const groups = useMemo(() => Map.groupBy(visible, b => b.group ?? ''), [visible])
  const totals = bots.reduce((t, b) => ({ deaths: t.deaths + b.live.stats.deaths, reconnects: t.reconnects + b.live.stats.reconnects }), { deaths: 0, reconnects: 0 })
  const pick = (id: string, on: boolean) => setPicked(s => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
  const pickAll = (on: boolean) => setPicked(on ? new Set(visible.map(b => b.id)) : new Set())
  const allState = selected.length === 0 ? false : selected.length === visible.length ? true : 'indeterminate' as const
  const sample = system?.sample

  return (
    <div className='mx-auto max-w-[1600px] space-y-6 p-4 md:p-6'>
      <PageHeader title='Dashboard' actions={<>
        <Button disabled={!bots.length} onClick={() => bulk('all', 'start')}><Play />Start all</Button>
        <Button disabled={!bots.length} onClick={() => bulk('all', 'stop')}><Square />Stop all</Button>
        <Button disabled={!bots.length} onClick={() => bulk('all', 'restart')}><RotateCcw />Restart all</Button>
        {bots.length > 1 && <Button asChild><Link to='/control'><Boxes />Controlar todos juntos</Link></Button>}
        <Button variant='primary' onClick={onCreate}><Plus />Nuevo bot</Button>
      </>} />

      <div className='overflow-hidden rounded-lg border bg-panel'>
        <div role='group' aria-label='Filtrar bots por estado' className='grid grid-cols-2 gap-px bg-line sm:grid-cols-5'>
          {(Object.keys(FILTERS) as Filter[]).map(k => (
            <button key={k} type='button' aria-pressed={filter === k} onClick={() => setFilter(k)} className={cn('px-4 py-3 text-left transition-colors hover:bg-hover max-sm:first:col-span-2', filter === k ? 'bg-hover' : 'bg-panel')}>
              <span className='nums block text-2xl font-semibold tracking-tight'>{bots.filter(FILTERS[k].test).length}</span>
              <span className='flex items-center gap-1.5 text-[13px] text-soft'>{FILTERS[k].dot && <span className={cn('size-2 rounded-full', FILTERS[k].dot)} />}{FILTERS[k].label}</span>
            </button>
          ))}
        </div>
        <dl className='nums flex flex-wrap gap-x-8 gap-y-2 border-t px-4 py-3 text-[13px] [&_dd]:inline [&_dd]:font-medium [&_dt]:mr-2 [&_dt]:inline [&_dt]:text-faint'>
          <div><dt>Actividad de la app</dt><dd>{system ? duration(now - system.startedAt) : '—'}</dd></div>
          <div><dt>RAM</dt><dd>{sample ? bytes(sample.rss) : '—'}</dd></div>
          <div><dt>CPU</dt><dd>{sample ? `${num(sample.cpu, 1)} %` : '—'}</dd></div>
          <div><dt>Muertes totales</dt><dd>{num(totals.deaths)}</dd></div>
          <div><dt>Reconexiones totales</dt><dd>{num(totals.reconnects)}</dd></div>
        </dl>
      </div>

      {!bots.length
        ? <Empty icon={Bot} title='Todavía no hay bots' body='Creá el primero con un usuario y la dirección de tu servidor. Viene con reaparición y reconexión automáticas activadas.' action={<Button variant='primary' onClick={onCreate}><Plus />Nuevo bot</Button>} />
        : <section aria-label='Bots' className='space-y-4'>
            <div className='flex min-h-9 flex-wrap items-center gap-3'>
              <label className='flex items-center gap-2 text-[13px] text-soft'><Checkbox checked={allState} onCheckedChange={v => pickAll(v === true)} />{selected.length ? `${selected.length} de ${visible.length} seleccionados` : 'Seleccionar todos'}</label>
              <AnimatePresence>
                {selected.length > 0 && <motion.div initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }} className='flex flex-wrap gap-1.5'>
                  <Button size='sm' variant='primary' onClick={() => { setExcluded(bots.filter(b => !selected.includes(b.id)).map(b => b.id)); nav('/control') }}><Boxes />Controlar juntos</Button>
                  <Button size='sm' onClick={() => bulk(selected, 'start')}><Play />Start</Button>
                  <Button size='sm' onClick={() => bulk(selected, 'stop')}><Square />Stop</Button>
                  <Button size='sm' onClick={() => bulk(selected, 'restart')}><RotateCcw />Restart</Button>
                  <Button size='sm' variant='danger' onClick={async () => { if (await confirm({ title: `¿Eliminar ${selected.length} bots?`, body: 'Se borran su configuración, sus estadísticas y su historial. No se puede deshacer.', action: 'Eliminar bots' })) await bulk(selected, 'delete') }}><Trash2 />Delete</Button>
                  <Button size='sm' variant='ghost' onClick={() => pickAll(false)}><X />Deseleccionar</Button>
                </motion.div>}
              </AnimatePresence>
              <div className='ml-auto'><Segmented label='Vista' value={settings.dashboardView} onChange={dashboardView => saveSettings({ dashboardView })} options={[{ value: 'grid', label: <LayoutGrid />, title: 'Tarjetas' }, { value: 'list', label: <List />, title: 'Lista' }]} /></div>
            </div>
            {!visible.length && <p className='rounded-lg border border-dashed border-line-strong py-10 text-center text-soft'>Ningún bot está en ese estado.</p>}
            {[...groups].sort(([a], [b]) => a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)).map(([group, list]) => (
              <div key={group} className='space-y-3'>
                {(groups.size > 1 || group) && <h2 className='font-medium'>{group || 'Sin grupo'} <span className='nums text-faint'>{list.length}</span></h2>}
                {settings.dashboardView === 'grid'
                  ? <div className='grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-4'>{list.map(b => <BotCard key={b.id} bot={b} selected={picked.has(b.id)} onSelect={v => pick(b.id, v)} />)}</div>
                  : <div className='overflow-x-auto rounded-lg border bg-panel'><table className='w-full min-w-[1080px] text-[13px]'><thead className='text-left text-faint'><tr className='h-9'>{['', 'Bot', 'Estado', 'Servidor', 'Versión', 'Vida / hambre', 'Coordenadas', 'Ping', 'Conectado hace', 'Muertes', ''].map((h, i) => <th key={i} className='px-3 font-normal'>{h}</th>)}</tr></thead><tbody>{list.map(b => <BotRow key={b.id} bot={b} selected={picked.has(b.id)} onSelect={v => pick(b.id, v)} />)}</tbody></table></div>}
              </div>
            ))}
          </section>}

      <section aria-label='Gráficos' className='grid gap-4 xl:grid-cols-2'>
        <ResourceChart metric='rss' title='Memoria RAM' /><ResourceChart metric='cpu' title='CPU' />
        <div className='xl:col-span-2'><StatsChart /></div>
      </section>
    </div>
  )
}
