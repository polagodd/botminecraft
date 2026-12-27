import { Copy, Download, Eye, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { normalizePluginMap, PLUGIN_DEFINITIONS } from '../../../shared/plugins.ts'
import type { Preset } from '../../../shared/types.ts'
import { NamedIcon, PRESET_ICONS } from '../components/icons.tsx'
import { configErrors, PluginFields } from '../components/PluginConfig.tsx'
import { Button } from '../components/ui/button.tsx'
import { Field, Input, Switch } from '../components/ui/form.tsx'
import { PageHeader } from '../components/ui/layout.tsx'
import { confirm, Dialog, Tooltip } from '../components/ui/overlay.tsx'
import { api, attempt, post } from '../lib/api.ts'
import { useStore } from '../lib/store.ts'

function PresetForm ({ preset, close }: { preset: Preset | null; close: () => void }) {
  const [d, setD] = useState({ name: preset?.name ?? '', description: preset?.description ?? '', icon: preset?.icon ?? 'Blocks', plugins: structuredClone(preset?.plugins ?? normalizePluginMap()) })
  const ro = preset?.readonly
  const errors = Object.fromEntries(PLUGIN_DEFINITIONS.map(p => [p.id, configErrors(p, d.plugins[p.id]!.config)]))
  const invalid = !d.name.trim() || Object.values(errors).some(e => Object.keys(e).length)
  const patch = (id: string, p: object) => setD(x => ({ ...x, plugins: { ...x.plugins, [id]: { ...x.plugins[id]!, ...p } } }))
  return (
    <form className='space-y-5' onSubmit={async e => { e.preventDefault(); if (await attempt(() => api(preset ? 'PUT' : 'POST', preset ? `/api/presets/${preset.id}` : '/api/presets', d), 'Preset guardado') !== null) close() }}>
      {ro ? <p className='text-soft'>{d.description} Es un preset de fábrica: duplicalo para modificarlo.</p> : <div className='grid gap-4 sm:grid-cols-2'>
        <Field label='Nombre'>{p => <Input {...p} value={d.name} maxLength={48} autoFocus onChange={e => setD({ ...d, name: e.target.value })} />}</Field>
        <Field label='Descripción'>{p => <Input {...p} value={d.description} maxLength={200} onChange={e => setD({ ...d, description: e.target.value })} />}</Field>
        <Field label='Icono' className='sm:col-span-2'>{() => <div role='radiogroup' aria-label='Icono' className='flex flex-wrap gap-1'>{PRESET_ICONS.map(i => <Button key={i} size='icon' variant={d.icon === i ? 'primary' : 'secondary'} role='radio' aria-checked={d.icon === i} aria-label={i} onClick={() => setD({ ...d, icon: i })}><NamedIcon name={i} /></Button>)}</div>}</Field>
      </div>}
      <div className='divide-y rounded-lg border'>
        {PLUGIN_DEFINITIONS.map(def => { const e = d.plugins[def.id]!; return (
          <div key={def.id} className='p-4'>
            <label className='flex items-center gap-3'><NamedIcon name={def.icon} className='size-4 text-soft' /><span className='flex-1 font-medium'>{def.name}</span><Switch disabled={ro} checked={e.enabled} onCheckedChange={enabled => patch(def.id, { enabled })} /></label>
            {e.enabled && <div className='mt-4'><PluginFields def={{ ...def, fields: def.fields.filter(f => f.type !== 'secret') }} disabled={ro} config={e.config} errors={errors[def.id]!} onChange={config => patch(def.id, { config })} /></div>}
          </div>
        ) })}
      </div>
      <div className='flex justify-end gap-2 border-t pt-4'><Button onClick={close}>{ro ? 'Cerrar' : 'Cancelar'}</Button>{!ro && <Button type='submit' variant='primary' disabled={invalid}>Guardar preset</Button>}</div>
    </form>
  )
}

export default function Presets () {
  const presets = useStore(s => s.presets)
  const [editing, setEditing] = useState<Preset | 'new' | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const load = async (f: File) => {
    await attempt(async () => {
      if (f.size > 256 * 1024) throw new Error('El archivo es demasiado grande para ser un preset')
      let json: any
      try { json = JSON.parse(await f.text()) } catch { throw new Error('El archivo no es un JSON válido') }
      if (json?.format !== 'mbm-preset') throw new Error('El archivo no es un preset exportado por esta aplicación')
      await post('/api/presets/import', json)
    }, 'Preset importado')
  }
  return (
    <div className='mx-auto max-w-[1600px] space-y-6 p-4 md:p-6'>
      <PageHeader title='Presets' description='Combinaciones de plugins listas para aplicar a cualquier bot. Nunca incluyen contraseñas.' actions={<><input ref={file} type='file' accept='.json,application/json' hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f) }} /><Button onClick={() => file.current?.click()}><Upload />Importar</Button><Button variant='primary' onClick={() => setEditing('new')}><Plus />Nuevo preset</Button></>} />
      <div className='grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4'>
        {presets.map(p => { const on = PLUGIN_DEFINITIONS.filter(d => p.plugins[d.id]?.enabled); return (
          <article key={p.id} className='flex flex-col rounded-lg border bg-panel'>
            <div className='flex flex-1 gap-3.5 p-4'><NamedIcon name={p.icon} className='mt-0.5 size-5 shrink-0 text-soft' />
              <div className='min-w-0'><h2 className='font-medium'>{p.name}{p.readonly && <span className='ml-2 text-[13px] font-normal text-faint'>De fábrica</span>}</h2><p className='mt-0.5 text-soft'>{p.description}</p><ul className='mt-3 flex flex-wrap gap-1.5'>{on.length ? on.map(d => <li key={d.id} className='flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-xs text-soft'><NamedIcon name={d.icon} className='size-3' />{d.name}</li>) : <li className='text-[13px] text-faint'>Ningún plugin activado</li>}</ul></div></div>
            <div className='flex justify-end gap-0.5 border-t p-2'>
              <Tooltip text={p.readonly ? 'Ver' : 'Editar'}><Button variant='ghost' size='icon' aria-label={`${p.readonly ? 'Ver' : 'Editar'} ${p.name}`} onClick={() => setEditing(p)}>{p.readonly ? <Eye /> : <Pencil />}</Button></Tooltip>
              <Tooltip text='Duplicar'><Button variant='ghost' size='icon' aria-label={`Duplicar ${p.name}`} onClick={() => attempt(() => post(`/api/presets/${p.id}/duplicate`), 'Preset duplicado')}><Copy /></Button></Tooltip>
              <Tooltip text='Exportar'><Button asChild variant='ghost' size='icon'><a href={`/api/presets/${p.id}/export`} download aria-label={`Exportar ${p.name}`}><Download /></a></Button></Tooltip>
              {!p.builtin && <Tooltip text='Eliminar'><Button variant='ghost' size='icon' aria-label={`Eliminar ${p.name}`} onClick={async () => { if (await confirm({ title: `¿Eliminar ${p.name}?`, body: 'Los bots que ya lo usan conservan su configuración.', action: 'Eliminar preset' })) await attempt(() => api('DELETE', `/api/presets/${p.id}`), 'Preset eliminado') }}><Trash2 /></Button></Tooltip>}
            </div>
          </article>
        ) })}
      </div>
      <Dialog open={!!editing} onOpenChange={o => { if (!o) setEditing(null) }} title={editing === 'new' ? 'Nuevo preset' : editing?.name ?? ''} wide>{editing && <PresetForm preset={editing === 'new' ? null : editing} close={() => setEditing(null)} />}</Dialog>
    </div>
  )
}
