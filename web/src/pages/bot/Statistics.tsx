import type { BotView } from '../../../../shared/types.ts'
import { StatsChart } from '../../components/Charts.tsx'
import { dateTime, distance, duration, num } from '../../lib/utils.ts'

export default function Statistics ({ bot }: { bot: BotView }) {
  const s = bot.live.stats
  const items: [string, string][] = [['Tiempo conectado', duration(s.uptimeMs)], ['Sesiones', num(s.sessions)], ['Muertes', num(s.deaths)], ['Reapariciones', num(s.respawns)], ['Desconexiones', num(s.disconnects)], ['Reconexiones', num(s.reconnects)], ['Errores', num(s.errors)], ['Distancia recorrida', distance(s.distance)], ['Última conexión', dateTime(s.lastConnectedAt)]]
  return (
    <div className='space-y-4'>
      <dl className='grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-line sm:grid-cols-3'>{items.map(([k, v]) => <div key={k} className='bg-panel px-4 py-3'><dt className='text-[13px] text-soft'>{k}</dt><dd className='nums mt-0.5 text-lg font-semibold tracking-tight'>{v}</dd></div>)}</dl>
      <StatsChart botId={bot.id} />
    </div>
  )
}
