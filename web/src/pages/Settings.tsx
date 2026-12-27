import { useEffect, useState } from 'react'
import { settingsSchema } from '../../../shared/schemas.ts'
import type { AppSettings } from '../../../shared/types.ts'
import { Button } from '../components/ui/button.tsx'
import { Field, Input, Switch } from '../components/ui/form.tsx'
import { Data, PageHeader, Panel } from '../components/ui/layout.tsx'
import { saveSettings, useStore } from '../lib/store.ts'
import { bytes, dateTime } from '../lib/utils.ts'

const FIELDS: { key: 'maxConcurrentBots' | 'connectSpacingMs' | 'viewDistance' | 'eventRetention'; label: string; help: string }[] = [
  { key: 'maxConcurrentBots', label: 'Bots simultáneos como máximo', help: 'De 1 a 200. Subilo de a poco mirando la RAM y la CPU en el Dashboard.' },
  { key: 'connectSpacingMs', label: 'Espera entre conexiones al mismo servidor (ms)', help: 'Paper y Spigot rechazan conexiones con menos de 4000 ms de diferencia.' },
  { key: 'viewDistance', label: 'Distancia de visión (chunks)', help: 'De 2 a 12. Menos chunks consumen menos memoria. Se aplica al reconectar.' },
  { key: 'eventRetention', label: 'Eventos guardados por bot', help: 'Los más viejos se borran solos.' }
]
export default function Settings () {
  const { settings, system, versions } = useStore()
  const [d, setD] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  useEffect(() => setD(Object.fromEntries(FIELDS.map(f => [f.key, String(settings[f.key])]))), [settings])
  const dirty = FIELDS.some(f => d[f.key] !== String(settings[f.key]))
  const save = () => {
    const patch: Partial<AppSettings> = {}; const errs: Record<string, string> = {}
    for (const f of FIELDS) { const r = settingsSchema.shape[f.key].safeParse(d[f.key] === '' ? NaN : Number(d[f.key])); if (r.success) patch[f.key] = r.data; else errs[f.key] = 'Valor fuera de rango' }
    setErrors(errs)
    if (!Object.keys(errs).length) void saveSettings(patch)
  }
  return (
    <div className='mx-auto max-w-3xl space-y-6 p-4 md:p-6'>
      <PageHeader title='Settings' />
      <Panel title='Rendimiento y límites'><form className='grid gap-5 sm:grid-cols-2' onSubmit={e => { e.preventDefault(); save() }}>
        {FIELDS.map(f => <Field key={f.key} label={f.label} help={f.help} error={errors[f.key]}>{p => <Input {...p} type='number' value={d[f.key] ?? ''} onChange={e => setD({ ...d, [f.key]: e.target.value })} />}</Field>)}
        <div className='flex justify-end sm:col-span-2'><Button type='submit' variant='primary' disabled={!dirty}>Guardar cambios</Button></div>
      </form></Panel>
      <Panel title='Interfaz'><label className='flex items-center justify-between gap-4'><span>Reducir animaciones</span><Switch checked={settings.reduceMotion} onCheckedChange={reduceMotion => saveSettings({ reduceMotion })} /></label></Panel>
      <Panel title='Sistema'><dl><Data label='Aplicación abierta desde'>{dateTime(system?.startedAt ?? null)}</Data><Data label='Núcleos de CPU'>{system?.cpuCount ?? '—'}</Data><Data label='Memoria de la PC'>{system ? bytes(system.totalMemory) : '—'}</Data><Data label='Versiones de Minecraft soportadas'>{versions.at(-1)} a {versions[0]}</Data></dl></Panel>
    </div>
  )
}
