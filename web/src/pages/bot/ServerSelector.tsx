import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Box, Circle, CircleStop, Copy, Eye, Footprints, MousePointerClick, PanelsTopLeft, Pencil, Play, Plus, Search, Send, Signpost, Trash2, User } from 'lucide-react'
import { useState } from 'react'
import { describeStep, serverKey, TEMPLATES, type Sequence, type Step } from '../../../../shared/sequences.ts'
import type { BotView, EntityKind, EntityView, InventoryView, PluginConfigMap } from '../../../../shared/types.ts'
import { MinecraftText, Texture } from '../../components/icons.tsx'
import { ItemCount, ItemIcon, MinecraftMenu } from '../../components/MinecraftMenu.tsx'
import { SequenceSelect } from '../../components/PluginConfig.tsx'
import { entityName, SequenceEditor, stepErrors, toRows, useEntities, type Row } from '../../components/SequenceEditor.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Checkbox, Field, Input, Segmented, Select, Switch } from '../../components/ui/form.tsx'
import { Panel } from '../../components/ui/layout.tsx'
import { confirm, Dialog, Menu, Tooltip } from '../../components/ui/overlay.tsx'
import { api, attempt, get, post } from '../../lib/api.ts'
import { useInventory } from '../../lib/hooks.ts'
import { useStore } from '../../lib/store.ts'
import { useTarget } from '../../lib/target.ts'
import { cn, num } from '../../lib/utils.ts'

interface Draft { id: string | null; name: string; server: string | null; rows: Row[]; recorded: boolean; auto: boolean }
const PLUGIN = 'server-selector'
const KINDS: Record<EntityKind, string> = { npc: 'NPC', player: 'Jugador', mob: 'Criatura', object: 'Objeto', hologram: 'Holograma' }

function Nearby ({ bot }: { bot: BotView }) {
  const { data, error } = useEntities(bot)
  const { act } = useTarget(bot)
  const [kind, setKind] = useState<'all' | EntityKind>('all')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const online = bot.live.status === 'online'
  const all = online ? data ?? [] : []
  const q = query.trim().toLowerCase()
  const list = all.filter(e => (kind === 'all' ? e.kind !== 'hologram' : e.kind === kind) && (!q || [e.name, e.typeName, e.type, ...e.labels, String(e.id)].some(t => t.toLowerCase().includes(q))))
  const sel = all.find(e => e.id === picked) ?? null
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); await fn(); setBusy(false) }
  const interact = (e: EntityView) => run(async () => {
    if (!e.reachable && ((await act({ type: 'walkToEntity', id: e.id, distance: 2, timeout: 60 }, true))?.outcome ?? 'rejected') === 'rejected') return
    await act({ type: 'interactEntity', id: e.id })
  })
  return (
    <Panel title='Entidades cercanas' actions={<Segmented label='Tipo de entidad' value={kind} onChange={setKind} options={[{ value: 'all', label: 'Todas' }, { value: 'npc', label: 'NPC' }, { value: 'player', label: 'Jugadores' }, { value: 'mob', label: 'Criaturas' }, { value: 'object', label: 'Objetos' }]} />} flush>
      <div className='relative border-b p-3'><Search className='pointer-events-none absolute top-1/2 left-6 size-4 -translate-y-1/2 text-faint' /><Input type='search' aria-label='Buscar entidad' placeholder='Buscar por nombre, tipo o ID' className='pl-9' value={query} onChange={e => setQuery(e.target.value)} /></div>
      <ul className='h-80 overflow-y-auto'>
        {list.map(e => (
          <li key={e.id}>
            <button type='button' aria-pressed={picked === e.id} onClick={() => setPicked(e.id)} className={cn('flex w-full items-center gap-3 border-b px-4 py-2 text-left transition-colors hover:bg-raised', picked === e.id && 'bg-hover hover:bg-hover')}>
              {e.type === 'player' ? <User className='size-6 shrink-0 p-0.5 text-soft' /> : <Texture name={e.kind === 'object' || e.type === 'armor_stand' ? e.type : `${e.type}_spawn_egg`} version={bot.live.gameVersion} className='size-6 shrink-0' />}
              <span className='min-w-0 flex-1'>
                <span className='block truncate'>{e.nameMotd && !e.labels.length ? <MinecraftText text={e.nameMotd} /> : entityName(e)}</span>
                <span className='nums block truncate text-xs text-faint'>{KINDS[e.kind]}, {e.typeName}, ID {e.id} en <span className='font-mono'>{num(e.position.x, 1)} / {num(e.position.y, 1)} / {num(e.position.z, 1)}</span></span>
              </span>
              <span className={cn('nums shrink-0 text-[13px]', e.reachable ? 'text-online' : 'text-soft')}>{num(e.distance, 1)} m</span>
            </button>
          </li>
        ))}
        {!list.length && <li className='px-4 py-10 text-center text-faint'>{!online ? 'Iniciá el bot para ver lo que tiene alrededor.' : error ? error.message : all.length ? 'Ninguna entidad coincide.' : 'No hay entidades cerca del bot.'}</li>}
      </ul>
      <div className='flex flex-wrap items-center gap-2 border-t p-3'>
        <p className='min-w-32 flex-1 truncate text-[13px] text-soft'>{sel ? entityName(sel) : 'Elegí una entidad de la lista'}</p>
        {bot.live.walking ? <Button size='sm' variant='danger' onClick={() => act({ type: 'stopMovement' })}><CircleStop />Detener</Button>
          : <Button size='sm' disabled={!sel || busy || !bot.live.alive} onClick={() => sel && run(() => act({ type: 'walkToEntity', id: sel.id, distance: 2, timeout: 60 }))}><Footprints />Caminar</Button>}
        <Button size='sm' disabled={!sel || busy || !bot.live.alive} onClick={() => sel && run(() => act({ type: 'lookAtEntity', id: sel.id }))}><Eye />Mirar</Button>
        <Button size='sm' variant='primary' disabled={!sel || busy || !bot.live.alive} title={sel && !sel.reachable ? 'Está lejos: primero camina hasta ahí' : undefined} onClick={() => sel && interact(sel)}><MousePointerClick />Interactuar</Button>
      </div>
    </Panel>
  )
}

function Hotbar ({ bot, inv }: { bot: BotView; inv: InventoryView }) {
  const { act } = useTarget(bot)
  return (
    <div className='flex w-fit gap-0.5'>
      {inv.slots.slice(36, 45).map((it, i) => {
        const button = <button key={i} type='button' disabled={!it || !!inv.container || !bot.live.alive} aria-label={`Usar slot ${i + 1}: ${it ? it.customName ?? it.displayName : 'vacío'}`} onClick={() => act({ type: 'useHotbar', slot: i })} className={cn('slot relative grid size-11 place-items-center max-sm:size-[8.6vw]', inv.selectedHotbar === i && 'outline-2 outline-online')}>{it && <><ItemIcon item={it} version={inv.version} className='size-7' /><ItemCount n={it.count} /></>}</button>
        return it ? <Tooltip key={i} text={<MinecraftText text={it.nameMotd ?? it.displayName} />}>{button}</Tooltip> : button
      })}
    </div>
  )
}

function ServerMenu ({ bot }: { bot: BotView }) {
  const { act } = useTarget(bot)
  const inv = useInventory(bot)
  const [text, setText] = useState('')
  const ready = bot.live.status === 'online' && !!inv?.available
  return (
    <Panel title='Menú del servidor' actions={inv?.container && <span className='text-[13px] text-online'>Abierto en vivo</span>}>
      <div className='space-y-5'>
        {ready && inv.container
          ? <><MinecraftMenu key={inv.container.title} bot={bot} inv={inv} container={inv.container} /><p className='text-[13px] text-faint'>Clic izquierdo o derecho como en el juego. Pasá el mouse para ver la descripción y el número de slot.</p></>
          : <div className='flex min-h-48 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line-strong px-6 py-8 text-center'><PanelsTopLeft className='size-6 text-faint' strokeWidth={1.5} /><p>Ningún menú abierto</p><p className='max-w-sm text-soft'>{ready ? 'Interactuá con un NPC, usá un objeto de la hotbar o enviá un comando. Cuando el servidor abra un menú aparece acá.' : 'Iniciá el bot para usar los menús del servidor.'}</p></div>}
        {ready && <div className='space-y-3 border-t pt-4'>
          {!inv.container && <div><p className='mb-1.5 text-[13px] text-soft'>Hotbar: clic para usar el objeto</p><Hotbar bot={bot} inv={inv} /></div>}
          <form className='flex gap-2' onSubmit={async e => { e.preventDefault(); if (text.trim() && await act({ type: 'chat', text }, true)) setText('') }}><Input aria-label='Comando o mensaje' placeholder='/server survival' maxLength={256} value={text} onChange={e => setText(e.target.value)} /><Button type='submit' disabled={!text.trim()}><Send />Enviar</Button></form>
        </div>}
      </div>
    </Panel>
  )
}

function DraftDialog ({ bot, draft, set, saved }: { bot: BotView; draft: Draft; set: (d: Draft | null) => void; saved: (s: Sequence, d: Draft) => Promise<void> }) {
  const here = serverKey(bot.target)
  const steps = draft.rows.map(r => r.step)
  const invalid = !steps.length || steps.some(stepErrors)
  const progress = bot.live.sequence
  const running = progress?.state === 'running'
  const { group, play, stopSequence } = useTarget(bot)
  const servers = [{ value: here, label: `Solo ${bot.target.serverName ?? here}` }, { value: 'all', label: 'Todos los servidores' }, ...(draft.server && draft.server !== here ? [{ value: draft.server, label: `Solo ${draft.server}` }] : [])]
  const save = async () => {
    const body = { name: draft.name, server: draft.server, steps }
    const s = await attempt(() => draft.id ? api<Sequence>('PUT', `/api/sequences/${draft.id}`, body) : post<Sequence>('/api/sequences', body), 'Secuencia guardada')
    if (s) await saved(s, draft)
  }
  return (
    <Dialog wide open onOpenChange={o => { if (!o) set(null) }} title={draft.id ? 'Editar secuencia' : draft.recorded ? 'Guardar grabación' : 'Nueva secuencia'} description='El bot hace estas acciones en orden. Arrastralas para cambiar el orden.'
      footer={<>
        <div className='mr-auto flex min-w-0 items-center gap-2'>
          {running ? <Button onClick={stopSequence}><CircleStop />Detener</Button>
            : <Button disabled={invalid || bot.live.status !== 'online'} title={bot.live.status !== 'online' ? 'El bot tiene que estar conectado' : undefined} onClick={() => play({ name: draft.name, steps })}><Play />Probar</Button>}
          {progress && progress.state !== 'done' && progress.error && <span className='truncate text-[13px] text-danger' title={progress.error}>{progress.error}</span>}
        </div>
        <Button onClick={() => set(null)}>Cancelar</Button><Button variant='primary' disabled={invalid || !draft.name.trim()} onClick={save}>Guardar</Button>
      </>}>
      <div className='space-y-5'>
        <div className='grid gap-4 sm:grid-cols-2'>
          <Field label='Nombre'>{p => <Input {...p} maxLength={48} placeholder='Entrar a Survival' value={draft.name} onChange={e => set({ ...draft, name: e.target.value })} />}</Field>
          <Field label='Servidor'>{p => <Select {...p} value={draft.server ?? 'all'} onChange={v => set({ ...draft, server: v === 'all' ? null : v })} options={servers} />}</Field>
        </div>
        <SequenceEditor bot={bot} rows={draft.rows} onChange={rows => set({ ...draft, rows })} />
        <label className='flex items-center gap-2.5'><Checkbox checked={draft.auto} onCheckedChange={v => set({ ...draft, auto: v === true })} />{group ? 'Repetirla cada vez que se conecten los bots elegidos' : `Repetirla cada vez que ${bot.name} se conecte`}</label>
      </div>
    </Dialog>
  )
}

export default function ServerSelector ({ bot }: { bot: BotView }) {
  const qc = useQueryClient()
  const here = serverKey(bot.target)
  const status = bot.live.plugins.find(p => p.id === PLUGIN)
  const { data: plugins } = useQuery({ queryKey: ['plugins', bot.id, PLUGIN, status?.enabled], queryFn: () => get<PluginConfigMap>(`/api/bots/${bot.id}/plugins`), placeholderData: p => p })
  const { data: sequences = [] } = useQuery({ queryKey: ['sequences'], queryFn: () => get<Sequence[]>('/api/sequences') })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [every, setEvery] = useState(false)
  const online = bot.live.status === 'online'
  const entry = plugins?.[PLUGIN]
  const chosen = String(entry?.config.sequenceId ?? '')
  const run = bot.live.sequence; const running = run?.state === 'running'
  const rec = bot.live.recording
  const others = sequences.filter(s => s.server && s.server !== here)
  const shown = every ? sequences : sequences.filter(s => !others.includes(s))

  const { group, play: playOn, stopSequence, patchPlugin } = useTarget(bot)
  const bots = useStore(s => s.bots)
  const members = group ? group.ids.flatMap(i => bots[i] ?? []) : []
  const automatic = members.filter(b => b.live.plugins.find(p => p.id === PLUGIN)?.enabled).length
  const failed = run ? members.filter(b => b.id !== bot.id && b.live.sequence?.name === run.name && b.live.sequence.state === 'error') : []
  const patch = async (body: { enabled?: boolean; config?: object }, message?: string) => {
    // En grupo, activar también iguala la secuencia: cada bot podía tener otra elegida.
    const full = group && body.enabled && !body.config && chosen ? { ...body, config: { sequenceId: chosen } } : body
    if (await patchPlugin(PLUGIN, full, message)) await qc.invalidateQueries({ queryKey: ['plugins'] })
  }
  const record = (op: string) => attempt(() => post<BotView>(`/api/bots/${bot.id}/recording`, { op }))
  const play = (id: string) => playOn({ sequenceId: id })
  const create = (steps: Step[], recorded = false): Draft => ({ id: null, name: '', server: here, rows: toRows(steps), recorded, auto: !chosen || recorded })
  const saved = async (s: Sequence, d: Draft) => {
    await qc.invalidateQueries({ queryKey: ['sequences'] })
    const active = chosen === s.id && !!entry?.enabled
    if (d.auto && !active) await patch({ enabled: true, config: { sequenceId: s.id } })
    else if (!d.auto && active) await patch({ enabled: false })
    if (d.recorded) await record('discard')
    setDraft(null)
  }
  const remove = async (s: Sequence) => {
    if (!await confirm({ title: `Eliminar «${s.name}»`, body: 'Los bots que la usan al conectarse dejan de entrar solos a la modalidad.', action: 'Eliminar' })) return
    if (await attempt(() => api('DELETE', `/api/sequences/${s.id}`), 'Secuencia eliminada') !== null) await qc.invalidateQueries({ queryKey: ['sequences'] })
  }
  const duplicate = async (s: Sequence) => { if (await attempt(() => post('/api/sequences', { name: `${s.name.slice(0, 40)} (copia)`, server: here, steps: s.steps }), 'Secuencia duplicada')) await qc.invalidateQueries({ queryKey: ['sequences'] }) }
  const finish = async () => { const b = await record('stop'); if (b?.live.recording) setDraft(create(b.live.recording.steps, true)) }

  return (
    <div className='space-y-4'>
      <section className={cn('rounded-lg border bg-panel', rec && 'border-danger/50')}>
        <div className='flex flex-wrap items-center gap-x-6 gap-y-3 p-4'>
          <label className='flex items-center gap-3'><Switch checked={!!entry?.enabled} disabled={!entry} onCheckedChange={enabled => patch({ enabled })} /><span className='font-medium'>Entrar solo al conectar{group && <span className='block text-[13px] font-normal text-faint'>Activado en {automatic} de {members.length}</span>}</span></label>
          <SequenceSelect aria-label='Secuencia al conectar' className='w-64' server={here} value={chosen} onChange={sequenceId => patch({ config: { sequenceId } })} />
          <div className='ml-auto flex flex-wrap gap-2'>
            {running ? <Button variant='danger' onClick={stopSequence}><CircleStop />Detener secuencia</Button>
              : <Button disabled={!online || !chosen || !!rec?.active} onClick={() => play(chosen)}><Play />Ejecutar ahora</Button>}
            {!rec && <Button variant='primary' disabled={!online || running} onClick={() => record('start')}><Circle className='fill-danger text-danger' />Grabar acciones</Button>}
          </div>
          {entry?.enabled && !chosen && <p className='w-full text-[13px] text-wait'>Elegí una secuencia, o grabá una nueva, para que el bot sepa qué hacer.</p>}
        </div>
        {rec && <div className='space-y-3 border-t p-4'>
          <div className='flex flex-wrap items-center gap-3'>
            <p className='flex-1'>{rec.active ? <><Circle className='mr-2 inline size-3 animate-pulse fill-danger text-danger' />Grabando. Usá los paneles de abajo como si estuvieras jugando.</> : 'La grabación terminó y todavía no la guardaste.'}</p>
            <Button size='sm' variant='ghost' onClick={() => record('discard')}>Descartar</Button>
            <Button size='sm' variant='primary' onClick={finish}>{rec.active ? 'Terminar y guardar' : 'Guardar'}</Button>
          </div>
          <ol className='flex flex-wrap gap-1.5'>{rec.steps.map((s, i) => <li key={i} className='nums animate-fade rounded-md border bg-canvas px-2 py-1 text-[13px]'><span className='mr-1.5 text-faint'>{i + 1}</span>{describeStep(s)}</li>)}</ol>
          {rec.notice && <p className='text-[13px] text-wait'>{rec.notice}</p>}
        </div>}
        {run && <div className='border-t px-4 py-3' role='status'>
          <div className='flex items-baseline justify-between gap-4 text-[13px]'>
            <p className='min-w-0 truncate'><span className='text-soft'>{run.name}: </span><span className={{ running: '', done: 'text-online', error: 'text-danger', stopped: 'text-wait' }[run.state]}>{run.state === 'error' || run.state === 'stopped' ? run.error : run.label}</span>{running && run.attempt > 1 && <span className='text-faint'> (intento {run.attempt})</span>}</p>
            <span className='nums shrink-0 text-faint'>{run.step} de {run.total}</span>
          </div>
          {!!failed.length && <p className='mt-1 text-[13px] text-danger'>{failed.slice(0, 3).map(b => `${b.name}: ${b.live.sequence!.error}`).join(' ')}{failed.length > 3 && ` Y ${failed.length - 3} más.`}</p>}
          <div className='mt-2 flex gap-1' aria-hidden>{Array.from({ length: run.total }, (_, i) => <span key={i} className={cn('h-1 flex-1 rounded-full', i + 1 < run.step || run.state === 'done' ? 'bg-online' : i + 1 > run.step ? 'bg-line-strong' : run.state === 'running' ? 'animate-pulse bg-ink' : run.state === 'error' ? 'bg-danger' : 'bg-wait')} />)}</div>
        </div>}
      </section>

      <div className='grid items-start gap-4 xl:grid-cols-2'>
        <Nearby bot={bot} />
        <ServerMenu bot={bot} />
      </div>

      <Panel title='Secuencias guardadas' flush actions={<div className='flex items-center gap-2'>
        {!!others.length && <Button size='sm' variant='ghost' onClick={() => setEvery(!every)}>{every ? 'Solo este servidor' : `Ver otras (${others.length})`}</Button>}
        <Menu items={[...TEMPLATES.map(t => ({ label: t.name, icon: <Signpost />, onSelect: () => setDraft(create(t.steps())) })), 'separator' as const, { label: 'Vacía', icon: <Box />, onSelect: () => setDraft(create([])) }]}><Button size='sm'><Plus />Nueva secuencia</Button></Menu>
      </div>}>
        {shown.length
          ? <ul>{shown.map(s => (
            <li key={s.id} className='flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 last:border-0'>
              <div className='min-w-48 flex-1'><p className='font-medium'>{s.name}{s.id === chosen && entry?.enabled && <span className='ml-2 text-[13px] font-normal text-online'>Al conectar</span>}</p><p className='truncate text-[13px] text-faint'>{s.server === null ? 'Todos los servidores' : s.server}. {s.steps.length} {s.steps.length === 1 ? 'acción' : 'acciones'}: {s.steps.map(describeStep).join(', ')}</p></div>
              <div className='flex gap-1'>
                <Button size='sm' disabled={!online || running || !!rec?.active} onClick={() => play(s.id)}><Play />Ejecutar</Button>
                <Button size='sm' onClick={() => setDraft({ id: s.id, name: s.name, server: s.server, rows: toRows(s.steps), recorded: false, auto: chosen === s.id && !!entry?.enabled })}><Pencil />Editar</Button>
                <Tooltip text='Duplicar en este servidor'><Button size='icon' variant='ghost' aria-label='Duplicar' onClick={() => duplicate(s)}><Copy /></Button></Tooltip>
                <Tooltip text='Eliminar'><Button size='icon' variant='ghost' aria-label='Eliminar' onClick={() => remove(s)}><Trash2 /></Button></Tooltip>
              </div>
            </li>
          ))}</ul>
          : <p className='px-4 py-8 text-center text-soft'>Todavía no hay secuencias para este servidor. Grabá tus acciones o armá una desde una plantilla.</p>}
      </Panel>
      {draft && <DraftDialog bot={bot} draft={draft} set={setDraft} saved={saved} />}
    </div>
  )
}
