import { Copy, type LucideIcon, LoaderCircle, Play, RotateCcw, Settings2, Square, Terminal, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useNavigate } from 'react-router-dom'
import type { BotStatus, BotView } from '../../../shared/types.ts'
import { ACTIVE_STATUSES } from '../../../shared/types.ts'
import { api, attempt, post } from '../lib/api.ts'
import { useNow } from '../lib/hooks.ts'
import { upsertBot } from '../lib/store.ts'
import { cn, duration, num } from '../lib/utils.ts'
import { Button } from './ui/button.tsx'
import { confirm, Tooltip, type MenuItem } from './ui/overlay.tsx'

export const STATUS: Record<BotStatus, { label: string; dot: string; text: string }> = {
  offline: { label: 'Desconectado', dot: 'bg-faint', text: 'text-soft' },
  queued: { label: 'En cola', dot: 'bg-wait', text: 'text-wait' },
  authenticating: { label: 'Autenticando', dot: 'bg-wait', text: 'text-wait' },
  connecting: { label: 'Conectando', dot: 'bg-wait', text: 'text-wait' },
  online: { label: 'Conectado', dot: 'bg-online', text: 'text-online' },
  reconnecting: { label: 'Reconectando', dot: 'bg-wait', text: 'text-wait' },
  stopping: { label: 'Deteniendo', dot: 'bg-wait', text: 'text-wait' },
  error: { label: 'Error', dot: 'bg-danger', text: 'text-danger' }
}
export const isActive = (b: BotView) => ACTIVE_STATUSES.includes(b.live.status)
export const displayUsername = (b: BotView) => b.profileName ?? b.username

export const StatusDot = ({ status, className }: { status: BotStatus; className?: string }) => <span aria-hidden className={cn('size-2 shrink-0 rounded-full', STATUS[status].dot, className)} />

export function StatusBadge ({ bot }: { bot: BotView }) {
  const now = useNow()
  const { status, alive, nextAttemptAt, sleeping } = bot.live
  const s = STATUS[status]
  const dead = status === 'online' && !alive
  const label = dead ? 'Muerto' : status === 'online' && sleeping ? 'Durmiendo' : status === 'reconnecting' && nextAttemptAt ? `Reconecta en ${duration(nextAttemptAt - now)}` : s.label
  return <span role='status' className={cn('nums inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap', dead ? 'text-danger' : s.text)}><span aria-hidden className={cn('size-2 rounded-full', dead ? 'bg-danger' : s.dot)} />{label}</span>
}

/** Recorta la cara (8,8) y la capa del casco (40,8) de la skin real de 64 px. */
export function BotHead ({ bot, size = 40, className }: { bot: BotView; size?: number; className?: string }) {
  const url = `/api/bots/${bot.id}/skin.png?u=${encodeURIComponent(`${bot.auth}-${bot.profileId ?? bot.username}`)}`
  const layer = (x: number) => ({ backgroundImage: `url("${url}")`, backgroundSize: `${size * 8}px auto`, backgroundPosition: `-${x * size}px -${size}px` })
  return (
    <span role='img' aria-label={`Avatar de ${displayUsername(bot)}`} className={cn('relative block shrink-0 overflow-hidden rounded-[3px] bg-raised', className)} style={{ width: size, height: size }}>
      <span className='pixelated absolute inset-0' style={layer(1)} /><span className='pixelated absolute inset-0' style={layer(5)} />
    </span>
  )
}

export async function botCommand (b: BotView, action: 'start' | 'stop' | 'restart') {
  const r = await attempt(() => post<BotView>(`/api/bots/${b.id}/${action}`))
  if (r) upsertBot(r)
}
type BulkAction = 'start' | 'stop' | 'restart' | 'delete'
export async function bulk (ids: 'all' | string[], action: BulkAction) {
  const r = await attempt(() => post<{ id: string; ok: boolean; error: string | null }[]>('/api/bots/bulk', { ids, action }))
  if (!r) return
  const bad = r.filter(x => !x.ok)
  const verb = { start: 'iniciados', stop: 'detenidos', restart: 'reiniciados', delete: 'eliminados' }[action]
  if (!r.length) toast.info('No hay bots a los que aplicar esa acción')
  else if (bad.length) toast.error(`${bad.length} de ${r.length} no se pudieron procesar: ${bad[0]!.error}`)
  else toast.success(`Bots ${verb}: ${r.length}`)
}

export async function deleteBot (b: BotView) {
  if (!await confirm({ title: `¿Eliminar ${b.name}?`, body: 'Se desconecta y se borran su configuración, sus estadísticas, su historial y su sesión de Microsoft. No se puede deshacer.', action: 'Eliminar bot' })) return false
  return await attempt(() => api('DELETE', `/api/bots/${b.id}`), `${b.name} eliminado`) !== null
}
export async function duplicateBot (b: BotView) {
  const r = await attempt(() => post<BotView>(`/api/bots/${b.id}/duplicate`))
  if (r) upsertBot(r)
  return r
}

export function useBotMenu (b: BotView): MenuItem[] {
  const nav = useNavigate()
  const active = isActive(b)
  return [
    { label: 'Start', icon: <Play />, onSelect: () => void botCommand(b, 'start'), disabled: active },
    { label: 'Stop', icon: <Square />, onSelect: () => void botCommand(b, 'stop'), disabled: !active || b.live.status === 'stopping' },
    { label: 'Restart', icon: <RotateCcw />, onSelect: () => void botCommand(b, 'restart') },
    'separator',
    { label: 'Open console', icon: <Terminal />, onSelect: () => nav(`/bots/${b.id}/console`) },
    { label: 'Configure', icon: <Settings2 />, onSelect: () => nav(`/bots/${b.id}/configuration`) },
    { label: 'Duplicate', icon: <Copy />, onSelect: () => void duplicateBot(b).then(r => { if (r) nav(`/bots/${r.id}/configuration`) }) },
    'separator',
    { label: 'Delete', icon: <Trash2 />, onSelect: () => void deleteBot(b), danger: true }
  ]
}

export function BotControls ({ bot, compact }: { bot: BotView; compact?: boolean }) {
  const active = isActive(bot); const stopping = bot.live.status === 'stopping'
  const size = compact ? 'sm' as const : 'md' as const
  return (
    <div className='flex items-center gap-1.5'>
      {active && !stopping
        ? <Button size={size} onClick={() => botCommand(bot, 'stop')}><Square />Stop</Button>
        : <Button size={size} variant='primary' disabled={stopping} onClick={() => botCommand(bot, 'start')}>{stopping ? <LoaderCircle className='animate-spin' /> : <Play />}Start</Button>}
      {compact
        ? <Tooltip text='Restart'><Button size='icon' disabled={stopping} aria-label={`Restart ${bot.name}`} onClick={() => botCommand(bot, 'restart')}><RotateCcw /></Button></Tooltip>
        : <Button size={size} disabled={stopping} onClick={() => botCommand(bot, 'restart')}><RotateCcw />Restart</Button>}
    </div>
  )
}

export function Meter ({ icon: Icon, value, color, label }: { icon: LucideIcon; value: number | null; color: string; label: string }) {
  return (
    <div className='flex items-center gap-2' role='meter' aria-label={label} aria-valuemin={0} aria-valuemax={20} aria-valuenow={value ?? 0}>
      <Icon className='size-3.5 shrink-0' style={{ color: value === null ? '#83838d' : color }} />
      <div className='h-1.5 flex-1 overflow-hidden rounded-full bg-line'><div className='h-full rounded-full transition-[width]' style={{ width: `${Math.min(100, (value ?? 0) * 5)}%`, background: color }} /></div>
      <span className='nums w-7 text-right text-[13px] text-soft'>{value === null ? '—' : num(value, 1)}</span>
    </div>
  )
}
