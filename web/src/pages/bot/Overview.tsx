import { Drumstick, Heart, HeartPulse } from 'lucide-react'
import { Link } from 'react-router-dom'
import { PLUGIN_DEFINITIONS } from '../../../../shared/plugins.ts'
import type { ActionResult, BotView, PluginState } from '../../../../shared/types.ts'
import { Meter } from '../../components/bot.tsx'
import { EventLine } from '../../components/EventLog.tsx'
import { NamedIcon } from '../../components/icons.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Data, Panel } from '../../components/ui/layout.tsx'
import { attempt, post } from '../../lib/api.ts'
import { useEvents, useNow } from '../../lib/hooks.ts'
import { cn, coords, dateTime, dimension, distance, duration, num } from '../../lib/utils.ts'

export const PLUGIN_STATE: Record<PluginState, { label: string; color: string }> = {
  disabled: { label: 'Desactivado', color: 'text-faint' }, idle: { label: 'En reposo', color: 'text-soft' }, running: { label: 'Funcionando', color: 'text-online' },
  waiting: { label: 'Esperando', color: 'text-wait' }, error: { label: 'Error', color: 'text-danger' }
}
const MODES: Record<string, string> = { survival: 'Supervivencia', creative: 'Creativo', adventure: 'Aventura', spectator: 'Espectador' }

export function Overview ({ bot }: { bot: BotView }) {
  const l = bot.live; const now = useNow()
  const { events } = useEvents({ botId: bot.id, categories: ['connection', 'error', 'death', 'respawn', 'plugin', 'action'], search: '' })
  const enabled = l.plugins.filter(p => p.enabled)
  const d = l.lastDeath
  return (
    <div className='grid gap-4 lg:grid-cols-3'>
      <Panel title='Estado'>
        <div className='mb-3 space-y-2'><Meter icon={Heart} value={l.health} color='#f2555a' label='Vida' /><Meter icon={Drumstick} value={l.food} color='#d08a4b' label='Hambre' /></div>
        {l.status === 'online' && !l.alive && <Button variant='primary' className='mb-3 w-full' onClick={() => attempt(() => post<ActionResult>(`/api/bots/${bot.id}/action`, { type: 'respawn' }))}><HeartPulse />Reaparecer ahora</Button>}
        <dl>
          <Data label='Coordenadas' mono>{l.position ? `${num(l.position.x, 1)} / ${num(l.position.y, 1)} / ${num(l.position.z, 1)}` : '—'}</Data>
          <Data label='Dimensión'>{dimension(l.dimension)}</Data>
          <Data label='Modo de juego'>{l.gameMode ? MODES[l.gameMode] ?? l.gameMode : '—'}</Data>
          <Data label='En la mano'>{l.heldItem ?? (l.status === 'online' ? 'Nada' : '—')}</Data>
          <Data label='Nivel de experiencia'>{num(l.level)}</Data>
        </dl>
      </Panel>
      <Panel title='Conexión'>
        <dl>
          <Data label='Conectado hace'>{l.connectedAt ? duration(now - l.connectedAt) : '—'}</Data>
          <Data label='Ping'>{l.ping === null ? '—' : `${l.ping} ms`}</Data>
          <Data label='Versión'>{l.gameVersion ?? (bot.target.version === 'auto' ? 'Automática' : bot.target.version)}</Data>
          <Data label='Protocolo'>{l.protocol ?? '—'}</Data>
          <Data label='Cuenta'>{bot.auth === 'microsoft' ? 'Microsoft' : 'Offline'}</Data>
          <Data label='Última conexión'>{dateTime(l.stats.lastConnectedAt)}</Data>
          <Data label='Tiempo total conectado'>{duration(l.stats.uptimeMs)}</Data>
          <Data label='Distancia recorrida'>{distance(l.stats.distance)}</Data>
        </dl>
      </Panel>
      <Panel title='Última muerte' actions={<span className='nums text-soft'>{num(l.stats.deaths)} en total</span>}>
        {d
          ? <dl><Data label='Cuándo'>{dateTime(d.at)}</Data><Data label='Dónde' mono>{coords(d.position)}</Data><Data label='Dimensión'>{dimension(d.dimension)}</Data><Data label='Reapareció en' mono>{coords(d.respawnPosition)}</Data><Data label='Tardó en volver'>{d.respawnedAt ? `${num((d.respawnedAt - d.at) / 1000, 1)} s` : 'Todavía no volvió'}</Data><div className='pt-2'><dt className='text-[13px] text-faint'>Causa</dt><dd className='mt-0.5'>{d.cause ?? 'El servidor no la informó'}</dd></div></dl>
          : <p className='text-soft'>Sin muertes desde que se abrió la aplicación.</p>}
      </Panel>
      <Panel title='Actividad reciente' className='lg:col-span-2' flush actions={<Button asChild size='sm' variant='ghost'><Link to={`/bots/${bot.id}/logs`}>Ver todo</Link></Button>}>
        <div className='py-2 font-mono text-[12.5px]'>{events.length ? events.slice(-12).reverse().map(e => <EventLine key={e.id} event={e} />) : <p className='px-4 py-6 font-sans text-sm text-soft'>Iniciá el bot para ver su actividad.</p>}</div>
      </Panel>
      <Panel title='Plugins activos' actions={<Button asChild size='sm' variant='ghost'><Link to={`/bots/${bot.id}/plugins`}>Administrar</Link></Button>}>
        {enabled.length
          ? <ul className='space-y-3'>{enabled.map(p => { const def = PLUGIN_DEFINITIONS.find(x => x.id === p.id)!; return <li key={p.id} className='flex items-start gap-3'><NamedIcon name={def.icon} className='mt-0.5 size-4 text-soft' /><div className='min-w-0'><p>{def.name}</p><p className={cn('truncate text-[13px]', PLUGIN_STATE[p.state].color)}>{p.detail ?? PLUGIN_STATE[p.state].label}</p></div></li> })}</ul>
          : <p className='text-soft'>Ningún plugin activado.</p>}
      </Panel>
    </div>
  )
}
