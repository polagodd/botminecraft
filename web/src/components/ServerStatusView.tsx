import { CircleCheck, CircleX, TriangleAlert } from 'lucide-react'
import type { ServerStatus } from '../../../shared/types.ts'
import { num } from '../lib/utils.ts'
import { MinecraftText } from './icons.tsx'

export function ServerStatusView ({ status: s }: { status: ServerStatus }) {
  if (!s.online) return <p className='flex items-start gap-2 text-danger'><CircleX className='mt-0.5 size-4 shrink-0' />{s.error ?? 'Sin respuesta'}</p>
  return (
    <div className='space-y-2'>
      {s.compatible
        ? <p className='flex items-center gap-2 text-online'><CircleCheck className='size-4' />En línea y compatible</p>
        : <p className='flex items-start gap-2 text-wait'><TriangleAlert className='mt-0.5 size-4 shrink-0' />{s.compatibilityNote}</p>}
      {s.motd && <p className='line-clamp-2 text-[13px] whitespace-pre-wrap text-soft'><MinecraftText text={s.motd} /></p>}
      <dl className='nums flex flex-wrap gap-x-5 gap-y-1 text-[13px] [&_dd]:inline [&_dt]:mr-1.5 [&_dt]:inline [&_dt]:text-faint'>
        <div><dt>Versión</dt><dd>{s.versionName ?? s.resolvedVersion ?? '—'}</dd></div>
        <div><dt>Protocolo</dt><dd>{s.protocol ?? '—'}</dd></div>
        <div><dt>Jugadores</dt><dd>{s.players ? `${num(s.players.online)} de ${num(s.players.max)}` : 'No publicado'}</dd></div>
        <div><dt>Latencia</dt><dd>{s.latency == null ? '—' : `${s.latency} ms`}</dd></div>
      </dl>
    </div>
  )
}
