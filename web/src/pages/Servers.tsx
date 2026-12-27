import { useQuery } from '@tanstack/react-query'
import { Bot, Pencil, Plus, RefreshCw, Server, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { serverInputSchema } from '../../../shared/schemas.ts'
import type { AuthType, ServerRecord, ServerStatus } from '../../../shared/types.ts'
import { CreateBotDialog } from '../components/BotForm.tsx'
import { SERVER_ICONS, Texture } from '../components/icons.tsx'
import { ServerStatusView } from '../components/ServerStatusView.tsx'
import { Button } from '../components/ui/button.tsx'
import { Field, Input, Segmented, Select, Switch } from '../components/ui/form.tsx'
import { Empty, PageHeader } from '../components/ui/layout.tsx'
import { confirm, Dialog, Tooltip } from '../components/ui/overlay.tsx'
import { api, attempt, get } from '../lib/api.ts'
import { useBotList, useStore } from '../lib/store.ts'
import { cn } from '../lib/utils.ts'

const NONE = '-'
function ServerForm ({ server, close }: { server: ServerRecord | null; close: () => void }) {
  const { versions, presets } = useStore()
  const [d, setD] = useState(() => server ? { ...server, port: String(server.port), group: server.defaults.group ?? '', presetId: server.defaults.presetId, autoStart: server.defaults.autoStart } : { name: '', host: '', port: '25565', version: '1.21.5', auth: 'offline' as AuthType, icon: 'grass_block', group: '', presetId: 'auto-respawn' as string | null, autoStart: false })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (p: Partial<typeof d>) => setD(x => ({ ...x, ...p }))
  const save = async () => {
    const r = serverInputSchema.safeParse({ ...d, port: Number(d.port) || NaN, defaults: { presetId: d.presetId, group: d.group, autoStart: d.autoStart } })
    if (!r.success) return setErrors(Object.fromEntries(r.error.issues.map(i => [i.path.join('.'), i.message])))
    if (await attempt(() => api(server ? 'PUT' : 'POST', server ? `/api/servers/${server.id}` : '/api/servers', r.data), server ? 'Servidor guardado' : 'Servidor creado') !== null) close()
  }
  return (
    <form className='space-y-5' onSubmit={e => { e.preventDefault(); void save() }}>
      <div className='grid gap-4 sm:grid-cols-6'>
        <Field label='Nombre' className='sm:col-span-6' error={errors.name}>{p => <Input {...p} autoFocus value={d.name} maxLength={48} placeholder='Mi servidor' onChange={e => set({ name: e.target.value })} />}</Field>
        <Field label='Dirección' className='sm:col-span-3' error={errors.host}>{p => <Input {...p} value={d.host} placeholder='play.ejemplo.com' onChange={e => { const m = /^([^:\s]+):(\d{1,5})$/.exec(e.target.value.trim()); set(m ? { host: m[1]!, port: m[2]! } : { host: e.target.value }) }} />}</Field>
        <Field label='Puerto' error={errors.port}>{p => <Input {...p} inputMode='numeric' value={d.port} onChange={e => set({ port: e.target.value.replace(/\D/g, '').slice(0, 5) })} />}</Field>
        <Field label='Versión' className='sm:col-span-2'>{p => <Select {...p} value={d.version} onChange={version => set({ version })} options={[{ value: 'auto', label: 'Automática' }, ...versions.map(v => ({ value: v, label: v }))]} />}</Field>
        <Field label='Autenticación' className='sm:col-span-6'>{() => <Segmented<AuthType> label='Autenticación' value={d.auth} onChange={auth => set({ auth })} options={[{ value: 'offline', label: 'Offline' }, { value: 'microsoft', label: 'Microsoft' }]} />}</Field>
        <Field label='Icono' className='sm:col-span-6' help='Mientras el servidor esté en línea se muestra su propio icono, si tiene.'>{() => <div role='radiogroup' aria-label='Icono' className='flex flex-wrap gap-1'>{SERVER_ICONS.map(i => <button key={i} type='button' role='radio' aria-checked={d.icon === i} aria-label={i.replaceAll('_', ' ')} data-active={d.icon === i} onClick={() => set({ icon: i })} className='slot grid size-11 place-items-center'><Texture name={i} kind={i === 'grass_block' ? 'block' : 'item'} className='size-7' /></button>)}</div>}</Field>
      </div>
      <div className='grid gap-4 border-t pt-5 sm:grid-cols-2'>
        <p className='text-soft sm:col-span-2'>Valores iniciales para los bots que crees con este perfil</p>
        <Field label='Preset'>{p => <Select {...p} value={d.presetId ?? NONE} onChange={v => set({ presetId: v === NONE ? null : v })} options={[{ value: NONE, label: 'Sin plugins' }, ...presets.map(x => ({ value: x.id, label: x.name }))]} />}</Field>
        <Field label='Grupo'>{p => <Input {...p} value={d.group} maxLength={32} onChange={e => set({ group: e.target.value })} />}</Field>
        <label className='flex items-center justify-between gap-4 sm:col-span-2'><span>Iniciar los bots al abrir la aplicación</span><Switch checked={d.autoStart} onCheckedChange={autoStart => set({ autoStart })} /></label>
      </div>
      <div className='flex justify-end gap-2 border-t pt-4'><Button onClick={close}>Cancelar</Button><Button type='submit' variant='primary'>{server ? 'Guardar cambios' : 'Crear servidor'}</Button></div>
    </form>
  )
}

function ServerCard ({ server: s, onEdit, onBot }: { server: ServerRecord; onEdit: () => void; onBot: () => void }) {
  const bots = useBotList().filter(b => b.serverId === s.id)
  const { data, isFetching, refetch } = useQuery({ queryKey: ['server-status', s.id, s.updatedAt], queryFn: () => get<ServerStatus>(`/api/servers/${s.id}/status`), refetchInterval: 30_000 })
  const remove = async () => {
    if (await confirm({ title: `¿Eliminar ${s.name}?`, body: bots.length ? `Los ${bots.length} bots que usan este perfil conservan la dirección actual, pero dejan de estar enlazados.` : 'Se elimina el perfil. No afecta a ningún bot.', action: 'Eliminar servidor' })) await attempt(() => api('DELETE', `/api/servers/${s.id}`), `${s.name} eliminado`)
  }
  return (
    <article className='flex flex-col rounded-lg border bg-panel'>
      <div className='flex items-center gap-3.5 p-4'>
        {data?.favicon ? <img src={data.favicon} alt='' className='pixelated size-12 rounded' /> : <span className='slot grid size-12 shrink-0 place-items-center'><Texture name={s.icon} kind={s.icon === 'grass_block' ? 'block' : 'item'} className='size-8' /></span>}
        <div className='min-w-0 flex-1'><h2 className='truncate font-medium'>{s.name}</h2><p className='truncate text-[13px] text-faint'>{s.host}:{s.port}, {s.version === 'auto' ? 'versión automática' : s.version}, {s.auth === 'microsoft' ? 'Microsoft' : 'offline'}</p></div>
        <Tooltip text='Consultar de nuevo'><Button variant='ghost' size='icon' aria-label='Consultar estado' onClick={() => refetch()}><RefreshCw className={cn(isFetching && 'animate-spin')} /></Button></Tooltip>
      </div>
      <div className='min-h-24 flex-1 border-t p-4'>{data ? <ServerStatusView status={data} /> : <p className='text-faint'>Consultando…</p>}</div>
      <div className='flex items-center justify-between border-t p-2.5 pl-4'><span className='nums text-[13px] text-soft'>{bots.length === 1 ? '1 bot' : `${bots.length} bots`}</span>
        <div className='flex gap-1'><Button size='sm' onClick={onBot}><Bot />Nuevo bot</Button><Button variant='ghost' size='icon' aria-label={`Editar ${s.name}`} onClick={onEdit}><Pencil /></Button><Button variant='ghost' size='icon' aria-label={`Eliminar ${s.name}`} onClick={remove}><Trash2 /></Button></div></div>
    </article>
  )
}

export default function Servers () {
  const servers = useStore(s => s.servers)
  const [editing, setEditing] = useState<ServerRecord | 'new' | null>(null)
  const [botFor, setBotFor] = useState<string>()
  const add = <Button variant='primary' onClick={() => setEditing('new')}><Plus />Nuevo servidor</Button>
  return (
    <div className='mx-auto max-w-[1600px] space-y-6 p-4 md:p-6'>
      <PageHeader title='Servers' description='Guardá una dirección una vez y reutilizala en todos tus bots.' actions={servers.length ? add : undefined} />
      {servers.length ? <div className='grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-4'>{servers.map(s => <ServerCard key={s.id} server={s} onEdit={() => setEditing(s)} onBot={() => setBotFor(s.id)} />)}</div>
        : <Empty icon={Server} title='Todavía no hay servidores guardados' body='Un perfil reúne dirección, versión, autenticación y los plugins iniciales de tus bots.' action={add} />}
      <Dialog open={!!editing} onOpenChange={o => { if (!o) setEditing(null) }} title={editing === 'new' ? 'Nuevo servidor' : 'Editar servidor'} wide>{editing && <ServerForm server={editing === 'new' ? null : editing} close={() => setEditing(null)} />}</Dialog>
      <CreateBotDialog open={!!botFor} onOpenChange={o => { if (!o) setBotFor(undefined) }} serverId={botFor} />
    </div>
  )
}
