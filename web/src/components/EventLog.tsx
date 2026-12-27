import { ArrowDownToLine, Download, Eraser, ListFilter, Search, SendHorizontal, Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { BotEvent, BotView, EventCategory } from '../../../shared/types.ts'
import { api, attempt } from '../lib/api.ts'
import { useDebounced, useEvents } from '../lib/hooks.ts'
import { useStore } from '../lib/store.ts'
import { useTarget } from '../lib/target.ts'
import { clock, cn, dateTime } from '../lib/utils.ts'
import { MinecraftText } from './icons.tsx'
import { Button } from './ui/button.tsx'
import { Input } from './ui/form.tsx'
import { confirm, Menu, Tooltip } from './ui/overlay.tsx'

export const CATEGORY: Record<EventCategory, { label: string; color: string }> = {
  server: { label: 'Servidor', color: 'text-soft' }, chat: { label: 'Chat', color: 'text-ink' }, command: { label: 'Enviado', color: 'text-[#6aabf1]' },
  connection: { label: 'Conexión', color: 'text-online' }, error: { label: 'Error', color: 'text-danger' }, death: { label: 'Muerte', color: 'text-[#ff8a5c]' },
  respawn: { label: 'Reaparición', color: 'text-[#2fc7b6]' }, plugin: { label: 'Plugin', color: 'text-[#a99bf5]' }, action: { label: 'Acción', color: 'text-wait' }
}
const LEVEL: Record<BotEvent['level'], string> = { info: '', success: '', warn: 'text-wait', error: 'text-danger' }

interface Line { event: BotEvent; ids: string[] }
/** Un anuncio del servidor le llega a cada bot: se muestra una sola vez. */
function mergeSame (events: BotEvent[]): Line[] {
  const out: Line[] = []; const last = new Map<string, Line>()
  for (const e of events) {
    const key = `${e.category}\n${e.message}`
    const seen = last.get(key)
    if (seen && e.ts - seen.event.ts < 4000 && !seen.ids.includes(e.botId)) { seen.ids.push(e.botId); continue }
    const line = { event: e, ids: [e.botId] }
    last.set(key, line); out.push(line)
  }
  return out
}
function GroupName ({ ids }: { ids: string[] }) {
  const bots = useStore(s => s.bots)
  const name = (id: string) => bots[id]?.name ?? 'Eliminado'
  return <span className={cn('w-32 shrink-0 truncate max-sm:w-20', ids.length > 1 && 'text-faint')} title={ids.map(name).join(', ')}>{ids.length > 1 ? `${ids.length} bots` : name(ids[0]!)}</span>
}

export function EventLine ({ event: e, name, showDate }: { event: BotEvent; name?: ReactNode; showDate?: boolean }) {
  const motd = typeof e.data?.motd === 'string' ? e.data.motd : null
  return (
    <div className='log-line flex gap-3 px-4 py-0.5 hover:bg-raised'>
      <time className='nums shrink-0 text-faint' dateTime={new Date(e.ts).toISOString()}>{showDate ? dateTime(e.ts) : clock(e.ts)}</time>
      <span className={cn('w-24 shrink-0 truncate max-sm:hidden', CATEGORY[e.category].color)}>{CATEGORY[e.category].label}</span>
      {name}
      <span className={cn('min-w-0 break-words whitespace-pre-wrap', LEVEL[e.level], e.category === 'command' && 'text-[#6aabf1]')}>{e.category === 'command' && '> '}{motd ? <MinecraftText text={motd} /> : e.message}</span>
    </div>
  )
}

interface Props { bot?: BotView; categories: EventCategory[]; /** Categorías visibles al abrir. */ initial?: EventCategory[]; /** IDs para una consola conjunta; `bot` es el que se está mirando. */ group?: string[]; input?: boolean; persistentClear?: boolean; showDate?: boolean; names?: (botId: string) => ReactNode; className?: string }
export function EventLog ({ bot, categories, initial = [], group, input, persistentClear, showDate, names, className }: Props) {
  const [active, setActive] = useState<EventCategory[]>(initial)
  const [text, setText] = useState('')
  const search = useDebounced(text)
  const [follow, setFollow] = useState(true)
  const log = useEvents({ botId: group ? undefined : bot?.id, group, categories: active.length ? active : categories, search })
  const lines = useMemo(() => group ? mergeSame(log.events) : null, [group, log.events])
  const box = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    if (anchor.current !== null) { el.scrollTop = el.scrollHeight - anchor.current; anchor.current = null } else if (follow) el.scrollTop = el.scrollHeight
  }, [log.events, follow])

  const onScroll = () => {
    const el = box.current!
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40
    if (bottom !== follow) setFollow(bottom)
  }
  const older = async () => { anchor.current = box.current!.scrollHeight - box.current!.scrollTop; setFollow(false); await attempt(log.loadOlder) }
  const toggle = (c: EventCategory) => setActive(a => a.includes(c) ? a.filter(x => x !== c) : [...a, c])
  const exportUrl = (format: string) => `/api/bots/${bot!.id}/events/export?${new URLSearchParams({ format, category: (active.length ? active : categories).join(','), ...(search && { search }) })}`

  return (
    <div className={cn('flex min-h-0 flex-col overflow-hidden rounded-lg border bg-panel', className)}>
      <div className='flex flex-wrap items-center gap-2 border-b p-2'>
        <div className='relative min-w-44 flex-1'><Search className='pointer-events-none absolute top-2.5 left-2.5 size-4 text-faint' /><Input type='search' aria-label='Buscar en los eventos' placeholder='Buscar' value={text} onChange={e => setText(e.target.value)} className='h-8 pl-8' /></div>
        <div role='group' aria-label='Filtrar por categoría' className='flex flex-wrap items-center gap-1'>
          <ListFilter className='mr-1 size-4 text-faint' aria-hidden />
          {categories.map(c => <button key={c} type='button' aria-pressed={active.includes(c)} onClick={() => toggle(c)} className={cn('h-7 rounded-md border px-2 text-xs transition-colors', active.includes(c) ? 'border-line-strong bg-hover' : 'border-transparent text-faint hover:text-ink', active.includes(c) && CATEGORY[c].color)}>{CATEGORY[c].label}</button>)}
        </div>
        <div className='ml-auto flex gap-0.5'>
          <Tooltip text={follow ? 'Autoscroll activado' : 'Ir al final y seguir los eventos nuevos'}><Button variant='ghost' size='icon' aria-pressed={follow} aria-label='Autoscroll' className={follow ? 'text-ink' : ''} onClick={() => setFollow(f => !f)}><ArrowDownToLine /></Button></Tooltip>
          {bot && !group && <Menu items={[{ label: 'Texto (.txt)', onSelect: () => location.assign(exportUrl('txt')) }, { label: 'JSON (.json)', onSelect: () => location.assign(exportUrl('json')) }]}><Button variant='ghost' size='icon' aria-label='Exportar logs'><Download /></Button></Menu>}
          <Tooltip text='Limpiar la vista. El historial se conserva'><Button variant='ghost' size='icon' aria-label='Limpiar la vista' onClick={log.clear}><Eraser /></Button></Tooltip>
          {persistentClear && bot && <Tooltip text='Borrar el historial guardado'><Button variant='ghost' size='icon' aria-label='Borrar historial' onClick={async () => {
            if (await confirm({ title: '¿Borrar el historial?', body: `Se eliminan todos los eventos guardados de ${bot.name}, también los que no coinciden con el filtro. Las estadísticas se conservan.`, action: 'Borrar historial' }) && await attempt(() => api('DELETE', `/api/bots/${bot.id}/events`), 'Historial borrado') !== null) log.clear()
          }}><Trash2 /></Button></Tooltip>}
        </div>
      </div>
      <div ref={box} onScroll={onScroll} tabIndex={0} role='log' aria-label='Eventos' className='min-h-0 flex-1 overflow-y-auto py-2 font-mono text-[12.5px] leading-[1.55]'>
        {log.hasMore && <div className='px-4 pb-2'><Button size='sm' variant='ghost' onClick={older}>Cargar anteriores</Button></div>}
        {lines?.map(l => <EventLine key={l.event.id} event={l.event} showDate={showDate} name={<GroupName ids={l.ids} />} />)}
        {!lines && log.events.map(e => <EventLine key={e.id} event={e} name={names?.(e.botId)} showDate={showDate} />)}
        {!log.events.length && <p className='px-4 py-8 text-center font-sans text-faint'>{log.error ?? (log.loading ? 'Cargando…' : text || active.length ? 'Ningún evento coincide con el filtro.' : 'Los eventos van a aparecer acá cuando el bot se conecte.')}</p>}
      </div>
      {input && bot && <CommandInput bot={bot} />}
    </div>
  )
}

const SENSITIVE = /^\/(?:[\w-]+:)?(?:login|l|log|register|reg|changepassword|changepw|cp|unregister|2fa|totp|premium)\s/i
/** Dentro del control general escribe con todos los bots elegidos. */
export function CommandInput ({ bot, recent, className }: { bot: BotView; recent?: boolean; className?: string }) {
  const { act, group } = useTarget(bot)
  const anyOnline = useStore(s => !!group?.ids.some(i => s.bots[i]?.live.status === 'online'))
  const key = `mbm:history:${group ? 'group' : bot.id}`
  const [history, setHistory] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(key) ?? '[]') } catch { return [] } })
  const [value, setValue] = useState('')
  const [index, setIndex] = useState<number | null>(null)
  const draft = useRef('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(history)) } catch { /* sin almacenamiento */ } }, [history, key])
  const online = group ? anyOnline : bot.live.status === 'online'
  const send = async (text = value.trim()) => {
    if (!text) return
    setValue(''); setIndex(null)
    // Las contraseñas nunca se guardan en el historial del navegador.
    if (!SENSITIVE.test(text)) setHistory(h => [...h.filter(x => x !== text), text].slice(-100))
    if (!await act({ type: 'chat', text }, true)) setValue(text)
  }
  const go = (to: number | null) => { setIndex(to); setValue(to === null ? draft.current : history[to]!); requestAnimationFrame(() => ref.current?.setSelectionRange(9999, 9999)) }
  return (<>
    <form className={cn('flex gap-2 border-t p-2', className)} onSubmit={e => { e.preventDefault(); void send() }}>
      <Input ref={ref} aria-label='Mensaje o comando' value={value} maxLength={256} disabled={!online} placeholder={online ? 'Escribí un mensaje o /comando' : group ? 'Iniciá los bots para escribir' : 'Iniciá el bot para escribir'} className='font-mono text-[13px]'
        onChange={e => { setValue(e.target.value); setIndex(null) }}
        onKeyDown={e => {
          if (e.key === 'ArrowUp' && history.length) { e.preventDefault(); if (index === null) draft.current = value; go(index === null ? history.length - 1 : Math.max(0, index - 1)) }
          if (e.key === 'ArrowDown' && index !== null) { e.preventDefault(); go(index + 1 >= history.length ? null : index + 1) }
        }} />
      <Button type='submit' variant='primary' disabled={!online || !value.trim()}><SendHorizontal />{group ? 'Enviar a todos' : 'Enviar'}</Button>
    </form>
    {recent && !!history.length && <div className='mt-3 flex flex-wrap items-center gap-1.5'><span className='mr-1 text-[13px] text-faint'>Recientes</span>{history.slice(-8).reverse().map(h => <button key={h} type='button' disabled={!online} onClick={() => send(h)} className='h-7 max-w-52 truncate rounded-md border bg-raised px-2 font-mono text-xs transition-colors hover:border-line-strong hover:bg-hover disabled:opacity-40'>{h}</button>)}</div>}
  </>)
}
