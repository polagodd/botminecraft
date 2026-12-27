import { useQuery } from '@tanstack/react-query'
import { ChartColumn, Table2 } from 'lucide-react'
import { useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { StatsBucket } from '../../../shared/types.ts'
import { get } from '../lib/api.ts'
import { useStore } from '../lib/store.ts'
import { bytes, clock, distance, duration, num } from '../lib/utils.ts'
import { Segmented, Select } from './ui/form.tsx'
import { Panel } from './ui/layout.tsx'

const axis = { stroke: '#474747', tick: { fill: '#9c9c9c', fontSize: 11 }, tickLine: false } as const
const Tip = ({ active, payload, title, format }: any) => active && payload?.length
  ? <div className='rounded-md border border-line-strong bg-raised px-2.5 py-1.5 text-xs shadow-xl shadow-black'><p className='text-soft'>{title(payload[0].payload)}</p><p className='nums mt-0.5 text-[13px] font-medium'>{format(payload[0].value)}</p></div>
  : null

export function ResourceChart ({ metric, title }: { metric: 'rss' | 'cpu'; title: string }) {
  const samples = useStore(s => s.samples)
  const format = (v: number) => metric === 'rss' ? bytes(v) : `${num(v, 1)} %`
  return (
    <Panel title={title} actions={<span className='nums text-soft'>{samples.length ? format(samples.at(-1)![metric]) : '—'}</span>}>
      <div className='h-40' role='img' aria-label={`${title} en los últimos 15 minutos`}>
        <ResponsiveContainer>
          <AreaChart data={samples} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke='#232327' />
            <XAxis {...axis} dataKey='ts' type='number' domain={['dataMin', 'dataMax']} tickFormatter={clock} minTickGap={70} />
            <YAxis {...axis} axisLine={false} width={62} tickCount={4} tickFormatter={format} domain={[0, (m: number) => metric === 'cpu' ? Math.max(5, Math.ceil(m * 1.2)) : m * 1.2]} />
            <Tooltip content={<Tip title={(p: any) => clock(p.ts)} format={format} />} cursor={{ stroke: '#83838d' }} isAnimationActive={false} />
            <Area dataKey={metric} stroke='#338ced' strokeWidth={2} fill='#338ced' fillOpacity={0.12} isAnimationActive={false} activeDot={{ r: 4, stroke: '#0c0c0e', strokeWidth: 2 }} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  )
}

type Range = 'hour' | 'day' | 'week'
type Metric = Exclude<keyof StatsBucket, 'start'>
const METRICS: { value: Metric; label: string; format: (v: number) => string }[] = [
  { value: 'uptimeMs', label: 'Tiempo conectado', format: duration }, { value: 'deaths', label: 'Muertes', format: num }, { value: 'respawns', label: 'Reapariciones', format: num },
  { value: 'reconnects', label: 'Reconexiones', format: num }, { value: 'disconnects', label: 'Desconexiones', format: num }, { value: 'errors', label: 'Errores', format: num }, { value: 'distance', label: 'Distancia recorrida', format: distance }
]
const label = (range: Range, start: number) => {
  const d = new Date(start)
  if (range === 'hour') return `${String(d.getHours()).padStart(2, '0')}:00`
  return `${d.getDate()}/${d.getMonth() + 1}`
}

export function StatsChart ({ botId }: { botId?: string }) {
  const [range, setRange] = useState<Range>('hour')
  const [metric, setMetric] = useState<Metric>('uptimeMs')
  const [table, setTable] = useState(false)
  const { data = [], error } = useQuery({ queryKey: ['stats', botId, range], queryFn: () => get<StatsBucket[]>(`${botId ? `/api/bots/${botId}/stats` : '/api/stats'}?range=${range}`), refetchInterval: 10_000 })
  const m = METRICS.find(x => x.value === metric)!
  const total = data.reduce((n, b) => n + b[metric], 0)
  const period = { hour: 'últimas 24 horas', day: 'últimos 14 días', week: 'últimas 12 semanas' }[range]
  const full = (b: StatsBucket) => range === 'week' ? `Semana del ${label(range, b.start)}` : range === 'day' ? new Date(b.start).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }) : `${new Date(b.start).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}, ${label(range, b.start)}`
  return (
    <Panel title={<span className='flex items-center gap-2'><Select aria-label='Métrica' className='h-8 w-48' value={metric} onChange={v => setMetric(v as Metric)} options={METRICS} /></span>}
      actions={<div className='flex gap-2'><Segmented label='Período' value={range} onChange={setRange} options={[{ value: 'hour', label: 'Hora' }, { value: 'day', label: 'Día' }, { value: 'week', label: 'Semana' }]} /><Segmented label='Vista' value={table ? 't' : 'c'} onChange={v => setTable(v === 't')} options={[{ value: 'c', label: <ChartColumn />, title: 'Gráfico' }, { value: 't', label: <Table2 />, title: 'Tabla' }]} /></div>}>
      {error ? <p className='text-danger'>{error.message}</p> : <>
        <p className='mb-3 text-soft'><span className='nums font-medium text-ink'>{m.format(total)}</span> en las {period}</p>
        {table
          ? <div className='h-56 overflow-y-auto'><table className='nums w-full text-[13px]'><thead className='sticky top-0 bg-panel text-left text-faint'><tr><th className='py-1.5 font-normal'>Período</th><th className='py-1.5 text-right font-normal'>{m.label}</th></tr></thead><tbody>{[...data].reverse().map(b => <tr key={b.start} className='border-t'><td className='py-1.5'>{full(b)}</td><td className='text-right'>{m.format(b[metric])}</td></tr>)}</tbody></table></div>
          : <div className='h-56' role='img' aria-label={`${m.label}, ${period}: ${m.format(total)}`}>
              <ResponsiveContainer>
                <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} stroke='#232327' />
                  <XAxis {...axis} dataKey='start' tickFormatter={v => label(range, v)} minTickGap={20} />
                  <YAxis {...axis} axisLine={false} width={64} tickCount={4} allowDecimals={false} tickFormatter={v => metric === 'uptimeMs' ? (v >= 3_600_000 ? `${num(v / 3_600_000, 1)} h` : `${num(v / 60_000, 1)} min`) : m.format(v)} domain={[0, (max: number) => Math.max(max, metric === 'uptimeMs' ? 60_000 : 4)]} />
                  <Tooltip content={<Tip title={full} format={m.format} />} cursor={{ fill: '#ffffff0d' }} isAnimationActive={false} />
                  <Bar dataKey={metric} fill='#338ced' radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>}
      </>}
    </Panel>
  )
}
