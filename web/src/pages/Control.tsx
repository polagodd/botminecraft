import { Boxes, Eye, HeartPulse, OctagonX, Play, RotateCcw, Square } from 'lucide-react'
import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { BotView, GroupResult } from '../../../shared/types.ts'
import { EVENT_CATEGORIES } from '../../../shared/types.ts'
import { BotHead, bulk, isActive, StatusBadge, StatusDot } from '../components/bot.tsx'
import { CommandInput, EventLog } from '../components/EventLog.tsx'
import { Button } from '../components/ui/button.tsx'
import { Select } from '../components/ui/form.tsx'
import { Empty, Panel } from '../components/ui/layout.tsx'
import { useWatchBot } from '../lib/hooks.ts'
import { useBotList } from '../lib/store.ts'
import { GroupContext, setExcluded, useExcluded, useTarget } from '../lib/target.ts'
import { cn, coords, dimension, num } from '../lib/utils.ts'

const Movement = lazy(() => import('./bot/Movement.tsx'))
const ServerSelector = lazy(() => import('./bot/ServerSelector.tsx'))
const Plugins = lazy(() => import('./bot/Plugins.tsx'))
const TABS = ['overview', 'console', 'server-selector', 'movement', 'plugins'] as const
const RESULT = { accepted: 'text-online', unconfirmed: 'text-soft', rejected: 'text-danger' }

const online = (b: BotView) => b.live.status === 'online'
const dead = (b: BotView) => online(b) && !b.live.alive

function Controls ({ leader, members }: { leader: BotView; members: BotView[] }) {
  const { act } = useTarget(leader)
  const active = members.filter(isActive); const idle = members.filter(b => !isActive(b)); const down = members.filter(dead)
  const run = (list: BotView[], action: 'start' | 'stop' | 'restart') => () => void bulk(list.map(b => b.id), action)
  return (
    <div className='flex flex-wrap gap-1.5'>
      <Button variant={idle.length ? 'primary' : 'secondary'} disabled={!idle.length} onClick={run(idle, 'start')}><Play />Start</Button>
      <Button disabled={!active.length} onClick={run(active, 'stop')}><Square />Stop</Button>
      <Button disabled={!active.length} onClick={run(active, 'restart')}><RotateCcw />Restart</Button>
      <Button disabled={!members.some(online)} onClick={() => act({ type: 'stopMovement' })}><OctagonX />Quedarse quietos</Button>
      <Button disabled={!down.length} onClick={() => act({ type: 'respawn' })}><HeartPulse />Reaparecer{!!down.length && ` (${down.length})`}</Button>
    </div>
  )
}

function Overview ({ leader, members, results }: { leader: BotView; members: BotView[]; results: Record<string, GroupResult> }) {
  return (
    <div className='space-y-4'>
      <Panel title='Comando para todos'>
        <CommandInput bot={leader} recent className='border-0 p-0' />
      </Panel>
      <Panel title='Bots elegidos' flush>
        <div className='overflow-x-auto'>
          <table className='w-full min-w-[760px] text-[13px]'>
            <thead className='text-left text-faint'><tr className='h-9'>{['Bot', 'Estado', 'Vida', 'Coordenadas', 'Dimensión', 'Última acción'].map(h => <th key={h} className='px-4 font-normal'>{h}</th>)}</tr></thead>
            <tbody>{members.map(b => {
              const s = b.live.sequence; const r = results[b.id]
              return (
                <tr key={b.id} className='h-11 border-t hover:bg-raised'>
                  <td className='px-4'><Link to={`/bots/${b.id}`} className='flex items-center gap-2.5 font-medium hover:underline'><BotHead bot={b} size={24} />{b.name}</Link></td>
                  <td className='px-4'><StatusBadge bot={b} /></td>
                  <td className='nums px-4'>{b.live.health === null ? '—' : num(b.live.health, 1)}</td>
                  <td className='nums px-4 whitespace-nowrap'>{coords(b.live.position)}</td>
                  <td className='px-4'>{dimension(b.live.dimension)}</td>
                  <td className='max-w-96 px-4'>{s?.state === 'running'
                    ? <span className='block truncate text-wait'>{s.name}: {s.label} ({s.step} de {s.total})</span>
                    : r ? <span className={cn('block truncate', RESULT[r.outcome])} title={r.message}>{r.message}</span> : <span className='text-faint'>—</span>}</td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}

export default function Control () {
  const { tab = 'overview' } = useParams()
  const bots = useBotList()
  const { excluded } = useExcluded()
  const [preferred, setPreferred] = useState('')
  const [results, setResults] = useState<Record<string, GroupResult>>({})
  const members = bots.filter(b => !excluded.includes(b.id))
  const key = members.map(b => b.id).join()
  const report = useCallback((r: GroupResult[]) => setResults(old => ({ ...old, ...Object.fromEntries(r.map(x => [x.id, x])) })), [])
  const group = useMemo(() => ({ ids: key ? key.split(',') : [], report }), [key, report])
  // La grabación vive en un bot: mientras dure no se cambia el que se está mirando.
  const leader = members.find(b => b.live.recording) ?? members.find(b => b.id === preferred && online(b)) ?? members.find(online) ?? members[0]
  useWatchBot(leader?.id ?? '')
  const toggle = (id: string) => setExcluded(excluded.includes(id) ? excluded.filter(x => x !== id) : [...excluded, id])
  const groups = [...new Set(bots.map(b => b.group).filter(g => g !== null))]
  const mirrored = tab === 'server-selector' || tab === 'movement' || tab === 'plugins'

  if (!bots.length) return <div className='p-4 md:p-6'><Empty icon={Boxes} title='Todavía no hay bots' body='Creá bots desde el Dashboard y desde acá vas a poder manejarlos todos juntos.' /></div>
  return (
    <GroupContext value={group}>
      <div className='flex min-h-full flex-col md:h-full'>
        <header className='border-b bg-panel md:sticky md:top-0 md:z-20'>
          <div className='flex flex-wrap items-center gap-x-6 gap-y-3 px-4 pt-4 pb-3 md:px-6'>
            <div className='min-w-0 flex-1'>
              <h1 className='text-lg font-semibold tracking-tight'>All bots</h1>
              <p className='nums whitespace-nowrap text-soft'>{members.filter(online).length} de {members.length} conectados{members.some(dead) && <span className='text-danger'>, {members.filter(dead).length} {members.filter(dead).length === 1 ? 'muerto' : 'muertos'}</span>}</p>
            </div>
            {leader && <Controls leader={leader} members={members} />}
          </div>
          <div className='flex flex-wrap items-center gap-1.5 px-4 pb-3 md:px-6' role='group' aria-label='Bots que se controlan'>
            {bots.map(b => {
              const on = !excluded.includes(b.id)
              return <button key={b.id} type='button' aria-pressed={on} onClick={() => toggle(b.id)} title={on ? 'Clic para dejarlo afuera' : 'Clic para incluirlo'} className={cn('flex h-8 items-center gap-2 rounded-md border pr-2.5 pl-1.5 text-[13px] transition-colors', on ? 'border-line-strong bg-hover' : 'text-faint opacity-60 hover:opacity-100')}><BotHead bot={b} size={20} className={on ? '' : 'grayscale'} />{b.name}<StatusDot status={b.live.status} className={dead(b) ? 'bg-danger' : ''} /></button>
            })}
            <span className='ml-1 flex gap-1'>
              {!!excluded.length && <Button size='sm' variant='ghost' onClick={() => setExcluded([])}>Todos</Button>}
              {groups.length > 1 && groups.map(g => <Button key={g} size='sm' variant='ghost' onClick={() => setExcluded(bots.filter(b => b.group !== g).map(b => b.id))}>Solo {g}</Button>)}
            </span>
          </div>
          <nav aria-label='Secciones' className='flex overflow-x-auto px-2 md:px-4'>
            {TABS.map(t => <Link key={t} to={`/control/${t}`} replace aria-current={t === tab ? 'page' : undefined} className={cn('border-b-2 px-3 py-2.5 whitespace-nowrap capitalize transition-colors hover:text-ink', t === tab ? 'border-ink text-ink' : 'border-transparent text-faint')}>{t.replace('-', ' ')}</Link>)}
          </nav>
        </header>
        <div className={cn('flex min-h-0 flex-1 flex-col gap-4 p-4 md:p-6', tab !== 'console' && 'md:overflow-y-auto')}>
          {!leader
            ? <Empty icon={Boxes} title='No hay ningún bot elegido' body='Tocá arriba los bots que querés manejar juntos.' action={<Button onClick={() => setExcluded([])}>Elegir todos</Button>} />
            : <>
                {mirrored && <div className='flex flex-wrap items-center gap-3 rounded-lg border border-line-strong bg-raised px-4 py-2.5'>
                  <Eye className='size-4 text-faint' /><p className='min-w-52 flex-1'>Ves lo que ve <span className='font-medium'>{leader.name}</span>. {tab === 'plugins' ? `Los cambios se guardan en los ${members.length} elegidos.` : `Lo que hagas acá lo repiten los ${members.filter(online).length} conectados.`}</p>
                  <Select aria-label='Bot que se mira' className='w-52' disabled={!!leader.live.recording} value={leader.id} onChange={setPreferred} options={members.filter(b => online(b) || b === leader).map(b => ({ value: b.id, label: b.name }))} />
                </div>}
                <Suspense>
                  {tab === 'overview' && <Overview leader={leader} members={members} results={results} />}
                  {tab === 'console' && <EventLog bot={leader} group={group.ids} input categories={[...EVENT_CATEGORIES]} initial={['server', 'chat', 'command', 'connection', 'error']} className='h-[70dvh] md:h-auto md:flex-1' />}
                  {tab === 'server-selector' && <ServerSelector key={leader.id} bot={leader} />}
                  {tab === 'movement' && <Movement key={leader.id} bot={leader} />}
                  {tab === 'plugins' && <Plugins key={leader.id} bot={leader} />}
                </Suspense>
              </>}
        </div>
      </div>
    </GroupContext>
  )
}
