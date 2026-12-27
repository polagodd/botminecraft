import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { SECRET_MASK, pluginConfigSchema, type PluginDefinition, type PluginField, type PostSpawnAction } from '../../../shared/plugins.ts'
import type { Sequence } from '../../../shared/sequences.ts'
import { get } from '../lib/api.ts'
import { Button } from './ui/button.tsx'
import { Field, Input, Select, Switch } from './ui/form.tsx'

type Config = Record<string, any>

/** Radix no admite valores vacíos en sus opciones. */
const NONE = 'none'
export function SequenceSelect ({ value, onChange, server, ...p }: { value: string; onChange: (v: string) => void; server?: string } & Omit<React.ComponentProps<typeof Select>, 'value' | 'onChange' | 'options'>) {
  const { data = [], isSuccess } = useQuery({ queryKey: ['sequences'], queryFn: () => get<Sequence[]>('/api/sequences') })
  const shown = data.filter(s => !server || !s.server || s.server === server || s.id === value)
  const options = [{ value: NONE, label: 'Ninguna' }, ...shown.map(s => ({ value: s.id, label: s.server && s.server !== server ? `${s.name} (${s.server})` : s.name }))]
  if (value && isSuccess && !data.some(s => s.id === value)) options.push({ value, label: 'Secuencia eliminada' })
  return <Select {...p} value={value || NONE} onChange={v => onChange(v === NONE ? '' : v)} options={options} />
}

export function NumberInput ({ value, onChange, ...p }: { value: number; onChange: (n: number) => void } & Omit<React.ComponentProps<'input'>, 'value' | 'onChange'>) {
  const [text, setText] = useState(String(value))
  useEffect(() => { setText(t => Number(t) === value || (t === '' && Number.isNaN(value)) ? t : String(value)) }, [value])
  return <Input {...p} type='number' value={text} onChange={e => { setText(e.target.value); onChange(e.target.value === '' ? NaN : Number(e.target.value)) }} />
}

const ACTIONS: { value: PostSpawnAction['type']; label: string; make: () => PostSpawnAction }[] = [
  { value: 'command', label: 'Enviar chat o comando', make: () => ({ type: 'command', text: '' }) },
  { value: 'wait', label: 'Esperar', make: () => ({ type: 'wait', seconds: 2 }) },
  { value: 'slot', label: 'Seleccionar slot', make: () => ({ type: 'slot', slot: 0 }) },
  { value: 'look', label: 'Mirar hacia', make: () => ({ type: 'look', yaw: 0, pitch: 0 }) },
  { value: 'interact', label: 'Interactuar con un bloque', make: () => ({ type: 'interact', x: 0, y: 64, z: 0 }) },
  { value: 'use', label: 'Usar el ítem en mano', make: () => ({ type: 'use' }) },
  { value: 'still', label: 'Quedarse quieto', make: () => ({ type: 'still' }) }
]

function ActionsEditor ({ value, onChange, disabled }: { value: PostSpawnAction[]; onChange: (v: PostSpawnAction[]) => void; disabled?: boolean }) {
  const patch = (i: number, p: object) => onChange(value.map((a, n) => n === i ? { ...a, ...p } as PostSpawnAction : a))
  const move = (i: number, by: number) => { const v = [...value]; const [x] = v.splice(i, 1); v.splice(i + by, 0, x!); onChange(v) }
  const number = (i: number, a: any, key: string, label: string, props = {}) => <label key={key} className='flex items-center gap-1.5 text-[13px] text-faint'>{label}<NumberInput className='w-24' disabled={disabled} value={a[key]} onChange={n => patch(i, { [key]: n })} {...props} /></label>
  return (
    <div className='space-y-2'>
      {!value.length && <p className='text-[13px] text-faint'>Sin acciones todavía.</p>}
      <ol className='space-y-2'>
        {value.map((a, i) => (
          <li key={i} className='flex flex-wrap items-center gap-2 rounded-md border bg-canvas p-2'>
            <span className='nums w-5 text-center text-[13px] text-faint'>{i + 1}</span>
            <Select aria-label='Tipo de acción' className='w-56' disabled={disabled} value={a.type} onChange={t => onChange(value.map((x, n) => n === i ? ACTIONS.find(k => k.value === t)!.make() : x))} options={ACTIONS} />
            {a.type === 'command' && <Input aria-label='Texto' className='min-w-40 flex-1' disabled={disabled} value={a.text} maxLength={256} placeholder='/home base' onChange={e => patch(i, { text: e.target.value })} />}
            {a.type === 'wait' && number(i, a, 'seconds', 'Segundos', { min: 0.1, step: 0.5 })}
            {a.type === 'slot' && <Select aria-label='Slot' className='w-24' disabled={disabled} value={String(a.slot)} onChange={s => patch(i, { slot: Number(s) })} options={Array.from({ length: 9 }, (_, n) => ({ value: String(n), label: String(n + 1) }))} />}
            {a.type === 'look' && <>{number(i, a, 'yaw', 'Yaw', { min: -180, max: 180 })}{number(i, a, 'pitch', 'Pitch', { min: -90, max: 90 })}</>}
            {a.type === 'interact' && ['x', 'y', 'z'].map(k => number(i, a, k, k.toUpperCase()))}
            {!disabled && <div className='ml-auto flex'>
              <Button variant='ghost' size='icon' aria-label='Subir' disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
              <Button variant='ghost' size='icon' aria-label='Bajar' disabled={i === value.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
              <Button variant='ghost' size='icon' aria-label='Quitar acción' onClick={() => onChange(value.filter((_, n) => n !== i))}><X /></Button>
            </div>}
          </li>
        ))}
      </ol>
      {!disabled && <Button size='sm' onClick={() => onChange([...value, ACTIONS[0]!.make()])}><Plus />Agregar acción</Button>}
    </div>
  )
}

function ListEditor ({ field, value, onChange, disabled }: { field: Extract<PluginField, { type: 'list' }>; value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const [text, setText] = useState('')
  // Conserva espacios finales: «/l » evita coincidir con «/list».
  const add = () => { if (text.trim() && !value.includes(text)) onChange([...value, text]); setText('') }
  return (
    <div className='space-y-2'>
      {!!value.length && <ul className='flex flex-wrap gap-1.5'>{value.map(v => <li key={v} className='flex items-center gap-1 rounded-md border bg-canvas py-0.5 pr-0.5 pl-2 font-mono text-xs whitespace-pre'>{v}{!disabled && <button type='button' aria-label={`Quitar ${v}`} className='rounded p-1 text-faint hover:text-ink' onClick={() => onChange(value.filter(x => x !== v))}><X className='size-3' /></button>}</li>)}</ul>}
      {!disabled && <div className='flex gap-2'><Input aria-label={`Agregar a ${field.label}`} value={text} placeholder={field.placeholder} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} /><Button onClick={add} disabled={!text.trim()}>Agregar</Button></div>}
    </div>
  )
}

export function configErrors (def: PluginDefinition, config: Config): Record<string, string> {
  const r = pluginConfigSchema(def).safeParse(config)
  return r.success ? {} : Object.fromEntries(r.error.issues.map(i => [String(i.path[0]), i.message.startsWith('Invalid input') ? 'Completá este campo' : i.message]))
}

export function PluginFields ({ def, config, onChange, errors, disabled }: { def: PluginDefinition; config: Config; onChange: (c: Config) => void; errors: Record<string, string>; disabled?: boolean }) {
  const set = (k: string, v: unknown) => onChange({ ...config, [k]: v })
  return (
    <div className='grid gap-4 sm:grid-cols-2'>
      {def.fields.map(f => {
        const v = config[f.key]
        if (f.type === 'boolean') return <label key={f.key} className='flex items-center justify-between gap-4 sm:col-span-2'><span>{f.label}{f.help && <span className='block text-xs text-faint'>{f.help}</span>}</span><Switch disabled={disabled} checked={v} onCheckedChange={c => set(f.key, c)} /></label>
        const wide = f.type === 'list' || f.type === 'actions'
        return (
          <Field key={f.key} label={f.type === 'number' && f.unit ? `${f.label} (${f.unit})` : f.label} help={f.help} error={errors[f.key]} className={wide ? 'sm:col-span-2' : undefined}>
            {p => f.type === 'number' ? <NumberInput {...p} disabled={disabled} min={f.min} max={f.max} step={f.step} value={v} onChange={n => set(f.key, n)} />
              : f.type === 'select' ? <Select {...p} disabled={disabled} value={v} onChange={x => set(f.key, x)} options={f.options} />
              : f.type === 'secret' ? <Input {...p} disabled={disabled} type='password' autoComplete='new-password' value={v === SECRET_MASK ? '' : v} placeholder={v === SECRET_MASK ? 'Guardada. Escribí para reemplazarla' : ''} onChange={e => set(f.key, e.target.value)} />
              : f.type === 'sequence' ? <SequenceSelect {...p} disabled={disabled} value={v} onChange={x => set(f.key, x)} />
              : f.type === 'list' ? <ListEditor field={f} disabled={disabled} value={v} onChange={x => set(f.key, x)} />
              : f.type === 'actions' ? <ActionsEditor disabled={disabled} value={v} onChange={x => set(f.key, x)} />
              : <Input {...p} disabled={disabled} value={v} maxLength={f.maxLength} placeholder={f.placeholder} onChange={e => set(f.key, e.target.value)} />}
          </Field>
        )
      })}
    </div>
  )
}
