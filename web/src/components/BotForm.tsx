import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff, Radio } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SECRET_MASK } from '../../../shared/plugins.ts'
import { botCreateSchema, botInputSchema, type BotInput } from '../../../shared/schemas.ts'
import type { AuthType, BotView, PluginConfigMap, ServerStatus } from '../../../shared/types.ts'
import { api, ApiError, attempt, get, post } from '../lib/api.ts'
import { upsertBot, useStore } from '../lib/store.ts'
import { ServerStatusView } from './ServerStatusView.tsx'
import { Button } from './ui/button.tsx'
import { Field, Input, Segmented, Select, Switch } from './ui/form.tsx'
import { Dialog } from './ui/overlay.tsx'

type Login = NonNullable<BotInput['serverLogin']>
type Draft = Omit<BotInput, 'port' | 'group' | 'serverLogin'> & { port: string; group: string; presetId: string | null }
const NONE = '-'
const fromBot = (b?: BotView): Draft => b
  ? { name: b.name, username: b.username, auth: b.auth, serverId: b.serverId, host: b.host, port: String(b.port), version: b.version, group: b.group ?? '', autoStart: b.autoStart, presetId: null }
  : { name: '', username: '', auth: 'offline', serverId: null, host: '', port: '25565', version: '1.21.5', group: '', autoStart: false, presetId: 'auto-respawn' }

export function useBotDraft (bot?: BotView, serverId?: string) {
  const { servers } = useStore.getState()
  const applyServer = (d: Draft, id: string | null): Draft => {
    const s = servers.find(x => x.id === id)
    if (!s) return { ...d, serverId: null }
    return { ...d, serverId: s.id, host: s.host, port: String(s.port), version: s.version, ...(bot ? {} : { auth: s.auth, group: s.defaults.group ?? d.group, autoStart: s.defaults.autoStart, presetId: s.defaults.presetId ?? d.presetId }) }
  }
  const [draft, setDraft] = useState<Draft>(() => applyServer(fromBot(bot), bot ? bot.serverId : serverId ?? null))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const qc = useQueryClient()
  const { data: plugins } = useQuery({ queryKey: ['plugins', bot?.id], queryFn: () => get<PluginConfigMap>(`/api/bots/${bot!.id}/plugins`), enabled: !!bot })
  const stored = plugins?.['server-login']
  // null = sin tocar: se muestra lo guardado y no se envía, para no pisar cambios hechos en Plugins.
  const [edited, setEdited] = useState<Login | null>(null)
  const login: Login = edited ?? { enabled: stored?.enabled ?? false, password: String(stored?.config.password ?? '') }
  const setLogin = (p: Partial<Login>) => { setEdited({ ...login, ...p }); setErrors(({ 'serverLogin.password': _, ...e }) => e) }
  const set = (p: Partial<Draft>) => { setDraft(d => ({ ...d, ...p })); setErrors(e => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in p)))) }
  const save = async (): Promise<BotView | null> => {
    const raw = { ...draft, name: draft.name.trim() || draft.username, port: Number(draft.port) || NaN, ...(edited ? { serverLogin: edited } : {}) }
    const parsed = (bot ? botInputSchema : botCreateSchema).safeParse(raw)
    if (!parsed.success) { setErrors(Object.fromEntries(parsed.error.issues.map(i => [i.path.join('.'), i.message]))); return null }
    setSaving(true)
    try {
      const r = await attempt(async () => {
        try { return await api<BotView>(bot ? 'PUT' : 'POST', bot ? `/api/bots/${bot.id}` : '/api/bots', parsed.data) } catch (e) { if (e instanceof ApiError) setErrors(e.fields); throw e }
      }, bot ? 'Cambios guardados' : `${raw.name} creado`)
      if (r) { upsertBot(r); if (bot && edited) { await qc.invalidateQueries({ queryKey: ['plugins', bot.id] }); setEdited(null) } }
      return r
    } finally { setSaving(false) }
  }
  return { draft, set, errors, saving, save, login, setLogin, loginReady: !bot || !!plugins, chooseServer: (id: string | null) => setDraft(d => applyServer(d, id)) }
}

/** Contraseña de /login y /register: la misma que usa el plugin Server Login. */
function LoginFields ({ form }: { form: ReturnType<typeof useBotDraft> }) {
  const { login, setLogin, loginReady, errors } = form
  const [visible, setVisible] = useState(false)
  const saved = login.password === SECRET_MASK
  return (
    <section className='space-y-4 border-t pt-5' aria-label='Login del servidor'>
      <label className='flex items-center justify-between gap-4'>
        <span>Login del servidor<span className='block text-xs text-faint'>Cuando el servidor lo pide, el bot se registra o inicia sesión solo.</span></span>
        <Switch checked={login.enabled} disabled={!loginReady} onCheckedChange={enabled => setLogin({ enabled })} />
      </label>
      {login.enabled && <Field label='Contraseña del bot en el servidor' error={errors['serverLogin.password']} help='Se guarda cifrada en esta PC. Si el bot ya está registrado, usá la misma contraseña.'>
        {p => <div className='flex gap-2'>
          <Input {...p} type={visible && !saved ? 'text' : 'password'} autoComplete='new-password' maxLength={128} value={saved ? '' : login.password} placeholder={saved ? 'Guardada. Escribí para reemplazarla' : ''} onChange={e => setLogin({ password: e.target.value })} />
          <Button disabled={saved || !login.password} aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={visible} onClick={() => setVisible(v => !v)}>{visible ? <EyeOff /> : <Eye />}</Button>
        </div>}
      </Field>}
    </section>
  )
}

export function BotFields ({ form, creating }: { form: ReturnType<typeof useBotDraft>; creating?: boolean }) {
  const { draft: d, set, errors: e, chooseServer } = form
  const { servers, versions, presets, bots } = useStore()
  const [status, setStatus] = useState<ServerStatus | null>(null)
  const [checking, setChecking] = useState(false)
  const linked = !!d.serverId
  const groups = [...new Set(Object.values(bots).map(b => b.group).filter(Boolean))] as string[]
  const check = async () => {
    setChecking(true); setStatus(null)
    setStatus(await attempt(() => post<ServerStatus>('/api/ping', { host: d.host, port: Number(d.port) || 0, version: d.version })))
    setChecking(false)
  }
  return (
    <div className='space-y-5'>
      <div className='grid gap-4 sm:grid-cols-2'>
        <Field label='Autenticación' className='sm:col-span-2' help={d.auth === 'microsoft' ? 'Para cuentas premium. Al iniciar el bot vas a recibir un código para ingresar en la web de Microsoft; la app nunca ve tu contraseña.' : 'Solo para servidores que admiten cuentas sin verificar.'}>
          {() => <Segmented<AuthType> label='Autenticación' value={d.auth} onChange={auth => set({ auth })} options={[{ value: 'offline', label: 'Offline' }, { value: 'microsoft', label: 'Microsoft' }]} />}
        </Field>
        <Field label={d.auth === 'microsoft' ? 'Username o etiqueta de la cuenta' : 'Username'} error={e.username} help={d.auth === 'microsoft' ? 'El nombre real se completa al iniciar sesión.' : undefined}>{p => <Input {...p} value={d.username} maxLength={64} placeholder='Steve' autoFocus={creating} onChange={x => set({ username: x.target.value })} />}</Field>
        <Field label='Nombre personalizado' error={e.name}>{p => <Input {...p} value={d.name} maxLength={48} placeholder={d.username || 'Bot de la granja'} onChange={x => set({ name: x.target.value })} />}</Field>
      </div>
      <div className='grid gap-4 border-t pt-5 sm:grid-cols-6'>
        <Field label='Servidor' className='sm:col-span-6' help={linked ? 'La dirección y la versión salen del perfil. Si editás el perfil, el bot usa los datos nuevos.' : undefined}>
          {p => <Select {...p} value={d.serverId ?? NONE} onChange={v => { setStatus(null); chooseServer(v === NONE ? null : v) }} options={[{ value: NONE, label: 'Ingresar dirección a mano' }, ...servers.map(s => ({ value: s.id, label: `${s.name} (${s.host})` }))]} />}
        </Field>
        <Field label='Dirección' className='sm:col-span-3' error={e.host}>{p => <Input {...p} value={d.host} disabled={linked} placeholder='play.ejemplo.com' onChange={x => {
          const m = /^([^:\s]+):(\d{1,5})$/.exec(x.target.value.trim())
          set(m ? { host: m[1]!, port: m[2]! } : { host: x.target.value })
        }} />}</Field>
        <Field label='Puerto' className='sm:col-span-1' error={e.port}>{p => <Input {...p} inputMode='numeric' value={d.port} disabled={linked} onChange={x => set({ port: x.target.value.replace(/\D/g, '').slice(0, 5) })} />}</Field>
        <Field label='Versión' className='sm:col-span-2' error={e.version}>{p => <Select {...p} disabled={linked} value={d.version} onChange={version => set({ version })} options={[{ value: 'auto', label: 'Automática' }, ...versions.map(v => ({ value: v, label: v }))]} />}</Field>
        <div className='space-y-3 sm:col-span-6'>
          <Button size='sm' onClick={check} disabled={!d.host || checking}><Radio />{checking ? 'Consultando…' : 'Consultar servidor'}</Button>
          {status && <div className='rounded-md border bg-canvas p-3'><ServerStatusView status={status} /></div>}
        </div>
      </div>
      <LoginFields form={form} />
      <div className='grid gap-4 border-t pt-5 sm:grid-cols-2'>
        <Field label='Grupo (opcional)' error={e.group}>{p => <><Input {...p} value={d.group} maxLength={32} list='bot-groups' placeholder='Survival' onChange={x => set({ group: x.target.value })} /><datalist id='bot-groups'>{groups.map(g => <option key={g} value={g} />)}</datalist></>}</Field>
        {creating && <Field label='Preset de plugins'>{p => <Select {...p} value={d.presetId ?? NONE} onChange={v => set({ presetId: v === NONE ? null : v })} options={[{ value: NONE, label: 'Sin plugins' }, ...presets.map(x => ({ value: x.id, label: x.name }))]} />}</Field>}
        <label className='flex items-center justify-between gap-4 sm:col-span-2'><span>Iniciar este bot al abrir la aplicación</span><Switch checked={d.autoStart} onCheckedChange={autoStart => set({ autoStart })} /></label>
      </div>
    </div>
  )
}

export function CreateBotDialog ({ open, onOpenChange, serverId }: { open: boolean; onOpenChange: (o: boolean) => void; serverId?: string }) {
  return <Dialog open={open} onOpenChange={onOpenChange} title='Nuevo bot' wide>{open && <CreateBody serverId={serverId} close={() => onOpenChange(false)} />}</Dialog>
}
function CreateBody ({ serverId, close }: { serverId?: string; close: () => void }) {
  const form = useBotDraft(undefined, serverId)
  const nav = useNavigate()
  return (
    <form onSubmit={async e => { e.preventDefault(); const b = await form.save(); if (b) { close(); nav(`/bots/${b.id}`) } }}>
      <BotFields form={form} creating />
      <div className='mt-6 flex justify-end gap-2 border-t pt-4'><Button onClick={close}>Cancelar</Button><Button type='submit' variant='primary' disabled={form.saving}>Crear bot</Button></div>
    </form>
  )
}
