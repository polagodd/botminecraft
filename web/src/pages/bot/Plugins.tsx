import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Save } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PLUGIN_DEFINITIONS, type PluginDefinition } from '../../../../shared/plugins.ts'
import type { BotEvent, BotView, PluginConfigEntry, PluginConfigMap } from '../../../../shared/types.ts'
import { EventLine } from '../../components/EventLog.tsx'
import { NamedIcon } from '../../components/icons.tsx'
import { configErrors, PluginFields } from '../../components/PluginConfig.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Field, Input, Switch } from '../../components/ui/form.tsx'
import { Dialog, Menu } from '../../components/ui/overlay.tsx'
import { api, attempt, get, post } from '../../lib/api.ts'
import { useEvents } from '../../lib/hooks.ts'
import { useStore } from '../../lib/store.ts'
import { useTarget } from '../../lib/target.ts'
import { cn } from '../../lib/utils.ts'
import { PLUGIN_STATE } from './Overview.tsx'

function PluginCard ({ bot, def, entry, events, onSaved }: { bot: BotView; def: PluginDefinition; entry: PluginConfigEntry; events: BotEvent[]; onSaved: (m: PluginConfigMap | null) => void }) {
  const [open, setOpen] = useState(false)
  const [config, setConfig] = useState(entry.config)
  const saved = JSON.stringify(entry.config)
  useEffect(() => setConfig(JSON.parse(saved)), [saved])
  const dirty = JSON.stringify(config) !== saved
  const errors = configErrors(def, config)
  const status = bot.live.plugins.find(p => p.id === def.id)
  const state = PLUGIN_STATE[status?.state ?? 'disabled']
  const target = useTarget(bot)
  const bots = useStore(s => s.bots)
  const on = target.group?.ids.filter(i => bots[i]?.live.plugins.find(p => p.id === def.id)?.enabled).length ?? 0
  const patch = async (body: { enabled?: boolean; config?: object }, msg?: string) => {
    if (target.group) { if (await target.patchPlugin(def.id, body, msg)) onSaved(null); return }
    const r = await attempt(() => api<PluginConfigMap>('PATCH', `/api/bots/${bot.id}/plugins/${def.id}`, body), msg); if (r) onSaved(r)
  }
  /** Solo lo que se tocó: en grupo, el resto de la configuración de cada bot queda como estaba. */
  const changed = () => Object.fromEntries(Object.entries(config).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(entry.config[k])))
  const log = events.filter(e => e.data?.plugin === def.id).slice(-8).reverse()
  return (
    <section className='rounded-lg border bg-panel'>
      <div className='flex items-start gap-3.5 p-4'>
        <NamedIcon name={def.icon} className={cn('mt-0.5 size-5 shrink-0', entry.enabled ? 'text-ink' : 'text-faint')} />
        <div className='min-w-0 flex-1'>
          <h3 className='font-medium'>{def.name}</h3><p className='text-soft'>{def.description}</p>
          {target.group ? <p className={cn('mt-1 text-[13px]', on ? 'text-online' : 'text-faint')}>Activado en {on} de {target.group.ids.length}</p> : <p className={cn('mt-1 text-[13px]', state.color)}>{state.label}{status?.detail && `: ${status.detail}`}</p>}
        </div>
        <Switch aria-label={`Activar ${def.name}`} checked={target.group ? on === target.group.ids.length : entry.enabled} onCheckedChange={enabled => patch({ enabled })} />
      </div>
      <button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className='flex w-full items-center gap-2 border-t px-4 py-2.5 text-[13px] text-soft transition-colors hover:text-ink'><ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />Configuración y logs{dirty && <span className='text-wait'>Cambios sin guardar</span>}</button>
      {open && <div className='animate-fade space-y-5 border-t p-4'>
        <PluginFields def={def} config={config} onChange={setConfig} errors={errors} />
        <div className='flex justify-end gap-2'><Button disabled={!dirty} onClick={() => setConfig(entry.config)}>Descartar</Button><Button variant='primary' disabled={!dirty || !!Object.keys(errors).length} onClick={() => patch({ config: changed() }, `${def.name}: cambios guardados`)}><Save />Guardar</Button></div>
        <div><h4 className='mb-1.5 text-[13px] text-soft'>Últimos registros</h4><div className='rounded-md border bg-canvas py-1.5 font-mono text-[12.5px]'>{log.length ? log.map(e => <EventLine key={e.id} event={e} />) : <p className='px-4 py-2 font-sans text-[13px] text-faint'>Este plugin todavía no registró nada.</p>}</div></div>
      </div>}
    </section>
  )
}

export default function Plugins ({ bot }: { bot: BotView }) {
  const qc = useQueryClient()
  const presets = useStore(s => s.presets)
  const signature = bot.live.plugins.map(p => `${p.id}:${p.enabled}`).join()
  const { data, error } = useQuery({ queryKey: ['plugins', bot.id, signature], queryFn: () => get<PluginConfigMap>(`/api/bots/${bot.id}/plugins`), placeholderData: p => p })
  const { events } = useEvents({ botId: bot.id, categories: ['plugin', 'error'], search: '' })
  const { group, applyPreset } = useTarget(bot)
  const [naming, setNaming] = useState<string | null>(null)
  if (!data) return <p className='text-soft'>{error?.message ?? 'Cargando plugins…'}</p>
  const store = (m: PluginConfigMap | null) => { if (m) qc.setQueryData(['plugins', bot.id, signature], m); void qc.invalidateQueries({ queryKey: ['plugins'] }) }
  return (
    <div className='mx-auto w-full max-w-4xl space-y-4'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <p className='text-soft'>Los cambios se aplican al instante, también con {group ? 'los bots conectados' : 'el bot conectado'}.</p>
        <div className='flex gap-2'>
          <Menu items={presets.map(p => ({ label: p.name, icon: <NamedIcon name={p.icon} />, onSelect: async () => { if (await applyPreset(p.id, `Preset ${p.name} aplicado`)) store(null) } }))}><Button size='sm'>Aplicar preset<ChevronDown /></Button></Menu>
          <Button size='sm' onClick={() => setNaming(`${bot.name}`)}>Guardar como preset</Button>
        </div>
      </div>
      {PLUGIN_DEFINITIONS.map(d => <PluginCard key={d.id} bot={bot} def={d} entry={data[d.id]!} events={events} onSaved={store} />)}
      <Dialog open={naming !== null} onOpenChange={o => { if (!o) setNaming(null) }} title='Guardar como preset' description='Copia los plugins y su configuración, sin contraseñas.'>
        <form className='space-y-4' onSubmit={async e => { e.preventDefault(); if (await attempt(() => post(`/api/presets/from-bot/${bot.id}`, { name: naming }), 'Preset guardado') !== null) setNaming(null) }}>
          <Field label='Nombre'>{p => <Input {...p} autoFocus maxLength={48} value={naming ?? ''} onChange={e => setNaming(e.target.value)} />}</Field>
          <div className='flex justify-end'><Button type='submit' variant='primary' disabled={!naming?.trim()}>Guardar preset</Button></div>
        </form>
      </Dialog>
    </div>
  )
}
