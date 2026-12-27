/** INTEGRACIÓN REAL: Server Selector contra Minecraft 1.21.5 (entidades, menús, secuencias y grabador). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { STEP_INFO, type Sequence, type Step } from '../../shared/sequences.ts'
import type { EntityView, InventoryView } from '../../shared/types.ts'
import { startApp, sleep, until, type TestApp } from './harness.ts'
import { McServer } from './mcServer.ts'

let mc: McServer; let app: TestApp
const HASH = 'a'.repeat(64)
const SKIN = Buffer.from(JSON.stringify({ textures: { SKIN: { url: `http://textures.minecraft.net/texture/${HASH}` } } })).toString('base64')
beforeAll(async () => {
  [mc, app] = await Promise.all([McServer.launch('selector'), startApp()])
  await app.api('PATCH', '/api/settings', { connectSpacingMs: 0 })
  mc.command(
    'setworldspawn 0 -60 0', 'forceload add -16 -16 31 31', 'gamemode creative @a',
    // Pared de tres bloques de alto: obliga a buscar un camino.
    'fill -4 -60 6 4 -58 6 stone',
    'summon chest_minecart 0 -60 12 {CustomName:[{text:"Selector ",color:"gold",bold:true},{text:"de Modalidades",color:"yellow"}],Items:[' +
      '{Slot:11b,id:"minecraft:grass_block",count:1,components:{"minecraft:custom_name":{text:"SURVIVAL",color:"green",bold:true,italic:false},"minecraft:lore":[{text:"Jugadores: 42",color:"gray"},{text:"Clic para entrar",color:"yellow"}]}},' +
      '{Slot:13b,id:"minecraft:diamond",count:8},' +
      `{Slot:15b,id:"minecraft:player_head",count:1,components:{"minecraft:profile":{properties:[{name:"textures",value:"${SKIN}"}]}}}]}`,
    'summon villager 8 -60 4 {NoAI:1b,Silent:1b}', 'summon text_display 8 -57.6 4 {text:{text:"BED WARS",color:"red"}}', 'summon text_display 8 -57.9 4 {text:"12 jugando"}',
    'summon zombie -8 -60 4 {NoAI:1b,Silent:1b,PersistenceRequired:1b,IsBaby:0b,ArmorItems:[]}'
  )
}, 130_000)
afterAll(async () => { await app?.close(); await mc?.stop(); app?.cleanup() }, 40_000)

const join = async (name: string) => { const b = await app.create(name, mc.port); await app.api('POST', `/api/bots/${b.id}/start`); await app.online(b.id); return b }
const near = (id: string) => app.api<EntityView[]>('GET', `/api/bots/${id}/entities`)
const cart = (id: string) => until('minecart', async () => (await near(id)).find(e => e.type === 'chest_minecart'))
const menu = async (id: string) => (await app.api<InventoryView>('GET', `/api/bots/${id}/inventory`)).container
const nether = (name: string) => mc.command(`execute in minecraft:the_nether run tp ${name} 0 100 0`, `execute in minecraft:the_nether run setblock 0 99 0 stone`)
const waitingServer = (id: string) => until('paso final', async () => { const s = (await app.bot(id)).live.sequence; if (s?.state === 'error') throw new Error(s.error!); return s?.label === STEP_INFO.waitServer.label }, 60_000)
const save = (name: string, steps: Step[]) => app.api<Sequence>('POST', '/api/sequences', { name, server: `127.0.0.1:${mc.port}`, steps }, 201)

describe('entidades cercanas', () => {
  it('lista, mira, camina rodeando obstáculos e interactúa', async () => {
    const b = await join('Vigia')
    const other = await join('Vecino')
    await cart(b.id)
    const list = await until('todas', async () => { const l = await near(b.id); return l.length >= 6 && l })
    const c = list.find(e => e.type === 'chest_minecart')!
    expect(c).toMatchObject({ kind: 'object', name: 'Selector de Modalidades', reachable: false })
    expect(c.nameMotd).toContain('§6')
    expect(c.position.z).toBeCloseTo(12.5, 1)
    expect(list.find(e => e.name === 'Vecino')).toMatchObject({ kind: 'player', type: 'player' })
    expect(list.find(e => e.type === 'villager')).toMatchObject({ labels: ['BED WARS', '12 jugando'] })
    expect(list.find(e => e.type === 'zombie')).toMatchObject({ kind: 'mob' })
    expect(await app.action(b.id, { type: 'interactEntity', id: c.id })).toMatchObject({ outcome: 'rejected' })
    expect(await app.action(b.id, { type: 'lookAtEntity', id: c.id })).toMatchObject({ outcome: 'accepted' })
    expect(Math.abs((await app.bot(b.id)).live.yaw!)).toBeLessThan(5)
    expect(await app.action(b.id, { type: 'walkToEntity', id: c.id })).toMatchObject({ outcome: 'accepted' })
    // Comprobación independiente: la posición según el servidor.
    const from = mc.output.length
    mc.command('data get entity Vigia Pos[2]')
    expect(Number(/data: ([\d.-]+)d/.exec(await mc.waitLog(/Vigia has the following entity data/, 5000, from))![1])).toBeGreaterThan(8)
    expect(await app.action(b.id, { type: 'interactEntity', id: c.id })).toMatchObject({ outcome: 'accepted', message: expect.stringContaining('Selector de Modalidades') })
    // Destino encerrado: tiene que rendirse, no quedar caminando.
    await app.action(b.id, { type: 'closeWindow' })
    const walking = app.action(b.id, { type: 'walkTo', x: 20, y: -60, z: 20 })
    await until('caminando', async () => (await app.bot(b.id)).live.walking)
    await app.action(b.id, { type: 'stopMovement' })
    expect(await walking).toMatchObject({ outcome: 'rejected', message: expect.stringContaining('cancelada') })
    mc.command('fill -20 -60 -20 -16 -57 -16 stone hollow')
    expect(await app.action(b.id, { type: 'walkTo', x: -18, y: -59, z: -18, timeout: 40 })).toMatchObject({ outcome: 'rejected' })
    for (const x of [b, other]) await app.api('DELETE', `/api/bots/${x.id}`)
  }, 120_000)
})

describe('menús', () => {
  it('muestra nombres, descripción y cabezas, y hace clic izquierdo y derecho', async () => {
    const b = await join('Clics')
    const c = await cart(b.id)
    await app.action(b.id, { type: 'walkToEntity', id: c.id })
    await app.action(b.id, { type: 'interactEntity', id: c.id })
    const m = (await menu(b.id))!
    expect(m.title).toBe('Selector de Modalidades')
    expect(m.titleMotd).toContain('§6')
    expect(m.slots[11]).toMatchObject({ name: 'grass_block', customName: 'SURVIVAL', nameMotd: expect.stringContaining('§a'), lore: [expect.stringContaining('Jugadores: 42'), expect.stringContaining('§e')] })
    expect(m.slots[15]).toMatchObject({ name: 'player_head', head: HASH })
    // Derecho toma la mitad; izquierdo deja todo. Lo confirma el servidor, no la predicción local.
    await app.action(b.id, { type: 'clickWindow', slot: 13, button: 'right' })
    await app.action(b.id, { type: 'clickWindow', slot: 22, button: 'left' })
    const from = mc.output.length
    mc.command('data get entity @e[type=chest_minecart,limit=1] Items')
    expect(await mc.waitLog(/entity data/, 5000, from)).toMatch(/(?=.*count: 4, Slot: 13b|.*Slot: 13b, .*count: 4)(?=.*Slot: 22b)/)
    // Un cambio hecho por el servidor se ve sin pedirlo.
    mc.command('item replace entity @e[type=chest_minecart,limit=1] container.0 with emerald 3')
    await until('esmeralda', async () => (await menu(b.id))!.slots[0]?.name === 'emerald')
    expect(await app.action(b.id, { type: 'closeWindow' })).toMatchObject({ outcome: 'accepted' })
    expect(await menu(b.id)).toBeNull()
    expect(await app.action(b.id, { type: 'clickWindow', slot: 0, button: 'left' })).toMatchObject({ outcome: 'rejected' })
    mc.command('item replace entity @e[type=chest_minecart,limit=1] container.13 with diamond 8', 'item replace entity @e[type=chest_minecart,limit=1] container.22 with air')
    mc.command('item replace entity Clics hotbar.4 with snowball[custom_name={text:"Lanzador"}] 5')
    await until('bola', async () => (await app.api<InventoryView>('GET', `/api/bots/${b.id}/inventory`)).slots[40])
    expect((await app.action(b.id, { type: 'useHotbar', slot: 4 })).outcome).not.toBe('rejected')
    await until('usada', async () => (await app.api<InventoryView>('GET', `/api/bots/${b.id}/inventory`)).slots[40]?.count === 4)
    await app.api('DELETE', `/api/bots/${b.id}`)
  }, 90_000)
})

describe('clics que el servidor cancela', () => {
  it('corrige lo que el bot cree tener en el cursor', async () => {
    mc.command('summon villager 3 -60 -4 {NoAI:1b,Silent:1b,CustomName:"Mercader",VillagerData:{profession:"minecraft:farmer",level:2,type:"minecraft:plains"},Offers:{Recipes:[{buy:{id:"minecraft:emerald",count:1},sell:{id:"minecraft:bread",count:1},maxUses:9}]}}')
    const b = await join('Cancelado')
    mc.command('item replace entity Cancelado hotbar.0 with dirt 5')
    const v = await until('mercader', async () => (await near(b.id)).find(e => e.name === 'Mercader'))
    expect(v.kind).toBe('npc')
    await app.action(b.id, { type: 'walkToEntity', id: v.id })
    expect(await app.action(b.id, { type: 'interactEntity', id: v.id })).toMatchObject({ outcome: 'accepted' })
    const m = (await menu(b.id))!
    const dirt = m.slots.findIndex(s => s?.name === 'dirt')
    await app.action(b.id, { type: 'clickWindow', slot: dirt, button: 'left' })
    expect((await menu(b.id))!.cursor).toMatchObject({ name: 'dirt', count: 5 })
    // El slot del resultado no acepta ítems: el servidor deshace el clic.
    await app.action(b.id, { type: 'clickWindow', slot: 2, button: 'left' })
    const after = (await menu(b.id))!
    expect(after.slots[2]).toBeNull()
    expect(after.cursor).toMatchObject({ name: 'dirt', count: 5 })
    await app.api('DELETE', `/api/bots/${b.id}`)
  }, 60_000)
})

describe('secuencias', () => {
  const make = <T extends Step['type']>(type: T, extra: object = {}) => ({ ...STEP_INFO[type].make(), ...extra }) as Step
  const template = (item: string) => [make('waitLobby', { seconds: 0.5 }), make('find', { name: 'selector de módalidades' }), make('approach'), make('interactEntity'), make('waitMenu', { title: 'modalidades' }), make('clickItem', { name: item }), make('waitServer')]

  it('entra sola a la modalidad al conectar y lo repite al reconectar', async () => {
    const s = await save('Survival', template('survival'))
    const b = await app.create('Automatico', mc.port)
    await app.plugin(b.id, 'server-selector', true, { sequenceId: s.id, retries: 0, retryDelay: 1 })
    for (let n = 0; n < 2; n++) {
      await app.api('POST', `/api/bots/${b.id}/start`)
      await waitingServer(b.id)
      nether('Automatico')
      const done = await until('completada', async () => { const l = (await app.bot(b.id)).live; return l.sequence?.state === 'done' && l })
      expect(done.dimension).toContain('nether')
      expect(done.plugins.find(p => p.id === 'server-selector')).toMatchObject({ detail: 'Entró a la modalidad' })
      mc.command('execute in minecraft:overworld run tp Automatico 0 -60 0', 'clear Automatico')
      mc.command('item replace entity @e[type=chest_minecart,limit=1] container.11 with grass_block[custom_name={text:"SURVIVAL"}]')
      await sleep(500)
      await app.api('POST', `/api/bots/${b.id}/stop`)
    }
    await app.api('DELETE', `/api/bots/${b.id}`)
  }, 120_000)

  it('explica qué falló, reintenta y se puede detener', async () => {
    const b = await join('Fallido')
    await app.api('POST', `/api/bots/${b.id}/sequence`, { name: 'Mala', steps: [make('find', { name: 'NoExiste', timeout: 1 })] }, 200)
    await app.plugin(b.id, 'server-selector', false, { sequenceId: '', retries: 1, retryDelay: 1 })
    const failed = await until('error', async () => { const s = (await app.bot(b.id)).live.sequence; return s?.state === 'error' && s }, 20_000)
    expect(failed.error).toContain('No apareció «NoExiste»')
    await app.api('POST', `/api/bots/${b.id}/sequence`, { name: 'Larga', steps: [make('wait', { seconds: 60 })] })
    await app.api('POST', `/api/bots/${b.id}/sequence`, { name: 'Otra', steps: [make('wait')] }, 409)
    await app.api('DELETE', `/api/bots/${b.id}/sequence`)
    expect((await app.bot(b.id)).live.sequence?.state).toBe('stopped')
    // Una secuencia se guarda legible: no admite contraseñas.
    await app.api('POST', '/api/sequences', { name: 'x', server: null, steps: [make('command', { text: '/login secreta1' })] }, 400)
    await app.api('DELETE', `/api/bots/${b.id}`)
  }, 60_000)

  it('graba lo hecho desde el panel y lo reproduce en otra conexión', async () => {
    const b = await join('Grabador')
    const rec = (op: string) => app.api('POST', `/api/bots/${b.id}/recording`, { op })
    await rec('start')
    await app.action(b.id, { type: 'chat', text: '/login noguardar1' })
    const c = await cart(b.id)
    await app.action(b.id, { type: 'walkToEntity', id: c.id })
    await app.action(b.id, { type: 'interactEntity', id: c.id })
    await app.action(b.id, { type: 'clickWindow', slot: 11, button: 'left' })
    nether('Grabador')
    const r = await until('grabado', async () => { const x = (await app.bot(b.id)).live.recording; return x?.steps.at(-1)?.type === 'waitServer' && x })
    expect(JSON.stringify(r)).not.toContain('noguardar1')
    expect(r.notice).toContain('login')
    expect(await menu(b.id)).toBeNull()
    await rec('stop')
    const steps = (await app.bot(b.id)).live.recording!.steps
    expect(steps.map(s => s.type).filter(t => t !== 'wait')).toEqual(['waitLobby', 'find', 'approach', 'interactEntity', 'waitMenu', 'clickItem', 'waitServer'])
    expect(steps.find(s => s.type === 'clickItem')).toMatchObject({ by: 'name', name: 'SURVIVAL', button: 'left' })
    const s = await save('Grabada', steps)
    await rec('discard')
    await app.plugin(b.id, 'server-selector', true, { sequenceId: s.id, retries: 0, retryDelay: 1 })
    mc.command('execute in minecraft:overworld run tp Grabador 0 -60 0', 'clear Grabador', 'item replace entity @e[type=chest_minecart,limit=1] container.11 with grass_block[custom_name={text:"SURVIVAL"}]')
    await sleep(500)
    await app.api('POST', `/api/bots/${b.id}/stop`)
    await app.api('POST', `/api/bots/${b.id}/start`)
    await waitingServer(b.id)
    nether('Grabador')
    await until('completada', async () => (await app.bot(b.id)).live.sequence?.state === 'done')
    // Editar, listar y borrar.
    await app.api('PUT', `/api/sequences/${s.id}`, { name: 'Renombrada', server: null, steps: steps.slice(0, 2) })
    expect(await app.api('GET', '/api/sequences')).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Renombrada', server: null })]))
    await app.api('DELETE', `/api/sequences/${s.id}`, undefined, 204)
    await app.api('DELETE', `/api/bots/${b.id}`)
  }, 120_000)
})
