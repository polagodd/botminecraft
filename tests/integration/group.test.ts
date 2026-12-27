/** INTEGRACIÓN REAL: muertes seguidas y control general de varios bots contra Minecraft 1.21.5. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { io } from 'socket.io-client'
import type { BotEvent, EntityView, GroupResult, InventoryView } from '../../shared/types.ts'
import { startApp, sleep, until, type TestApp } from './harness.ts'
import { McServer } from './mcServer.ts'

let mc: McServer; let app: TestApp
beforeAll(async () => {
  [mc, app] = await Promise.all([McServer.launch('group'), startApp()])
  await app.api('PATCH', '/api/settings', { connectSpacingMs: 0 })
  mc.command('setworldspawn 0 -60 0', 'forceload add -16 -16 31 31',
    'summon chest_minecart 0 -60 6 {CustomName:"Modalidades",Items:[{Slot:11b,id:"minecraft:grass_block",count:1,components:{"minecraft:custom_name":{text:"ANARQUICO"}}}]}')
}, 130_000)
afterAll(async () => { await app?.close(); await mc?.stop(); app?.cleanup() }, 40_000)

const join = async (name: string) => { const b = await app.create(name, mc.port); await app.api('POST', `/api/bots/${b.id}/start`); await app.online(b.id); return b }
const group = (ids: 'all' | string[], leader: string, action: object, expected = 200) => app.api<GroupResult[]>('POST', '/api/group/action', { ids, leader, action }, expected)
const inventory = (id: string) => app.api<InventoryView>('GET', `/api/bots/${id}/inventory`)

describe('muertes seguidas', () => {
  it('nunca queda muerto aunque lo maten apenas reaparece', async () => {
    const b = await app.create('Yunque', mc.port)
    await app.plugin(b.id, 'auto-respawn', true, { delayMs: 600 })
    await app.api('POST', `/api/bots/${b.id}/start`)
    await app.online(b.id)
    const t = setInterval(() => mc.command('kill Yunque'), 100)
    let alive = Date.now(); let longest = 0
    try {
      for (const end = Date.now() + 12_000; Date.now() < end; await sleep(25)) {
        const v = app.manager.get(b.id).live()
        if (v.alive) alive = Date.now()
        longest = Math.max(longest, Date.now() - alive)
      }
    } finally { clearInterval(t) }
    const s = (await app.bot(b.id)).live.stats
    expect(s.deaths).toBeGreaterThan(8)
    expect(longest).toBeLessThan(2500)
    await until('vivo al final', async () => (await app.bot(b.id)).live.alive, 3000)
    await app.api('DELETE', `/api/bots/${b.id}`)
  }, 60_000)
})

describe('control general', () => {
  it('maneja chat, muerte, NPC, menús, secuencias y plugins de todos juntos', async () => {
    const bots = [await join('Grupo_1'), await join('Grupo_2'), await join('Grupo_3')]
    const ids = bots.map(b => b.id); const [a, , c] = ids as [string, string, string]
    const off = await app.create('Apagado', mc.port)
    const ok = (r: GroupResult[]) => { expect(r.map(x => x.id).sort()).toEqual([...ids].sort()); expect(r.filter(x => x.outcome === 'rejected')).toEqual([]) }

    const socket = io(app.url, { transports: ['websocket'] }); const live: BotEvent[] = []
    socket.on('console', (l: BotEvent[]) => live.push(...l)); socket.emit('console', true); await sleep(200)
    ok(await group('all', a, { type: 'chat', text: 'hola a todos' }))
    for (const b of bots) await mc.waitLog(new RegExp(`<${b.username}> hola a todos`))
    await until('consola conjunta', () => new Set(live.filter(e => e.message.includes('hola a todos')).map(e => e.botId)).size === 3)
    socket.close()
    const past = await app.api<{ events: BotEvent[] }>('GET', `/api/events?category=chat&bots=${a},${c}`)
    expect(new Set(past.events.map(e => e.botId))).toEqual(new Set([a, c]))

    // Solo reaparecen los que están muertos.
    await group(ids, a, { type: 'respawn' }, 409)
    mc.command('kill Grupo_1', 'kill Grupo_3')
    await until('dos muertos', async () => !(await app.bot(a)).live.alive && !(await app.bot(c)).live.alive)
    expect((await group(ids, a, { type: 'respawn' })).map(r => [r.id, r.outcome]).sort()).toEqual([[a, 'accepted'], [c, 'accepted']].sort())

    // Uno tiene el objeto en otro lugar del inventario y otro no lo tiene.
    mc.command('item replace entity Grupo_1 hotbar.0 with snowball[custom_name="Lanzador"] 5', 'item replace entity Grupo_2 hotbar.6 with snowball[custom_name="Lanzador"] 5')
    await until('objetos', async () => (await inventory(a)).slots[36] && (await inventory(ids[1]!)).slots[42])
    const used = await group(ids, a, { type: 'useHotbar', slot: 0 })
    expect(used.find(r => r.id === c)).toMatchObject({ outcome: 'rejected', message: expect.stringContaining('Lanzador') })
    await until('usado en cada slot', async () => (await inventory(a)).slots[36]?.count === 4 && (await inventory(ids[1]!)).slots[42]?.count === 4)

    const cart = await until('minecart', async () => (await app.api<EntityView[]>('GET', `/api/bots/${a}/entities`)).find(e => e.type === 'chest_minecart'))
    ok(await group(ids, a, { type: 'walkToEntity', id: cart.id }))
    ok(await group(ids, a, { type: 'interactEntity', id: cart.id }))
    for (const id of ids) expect((await inventory(id)).container?.title).toBe('Modalidades')
    // El cofre común no confirma los clics; alcanza con que el objeto haya salido de su lugar.
    const click = await group(ids, a, { type: 'clickWindow', slot: 11, button: 'left' })
    expect(click.find(r => r.id === a)!.outcome).not.toBe('rejected')
    expect((await inventory(a)).container!.slots[11]).toBeNull()
    ok(await group(ids, a, { type: 'closeWindow' }))
    for (const id of ids) expect((await inventory(id)).container).toBeNull()

    const plugin = await app.api<GroupResult[]>('PATCH', '/api/group/plugins/auto-respawn', { ids: 'all', patch: { enabled: true, config: { delayMs: 250 } } })
    expect(plugin).toHaveLength(4)
    expect((await app.api('GET', `/api/bots/${off.id}/plugins`))['auto-respawn']).toMatchObject({ enabled: true, config: { delayMs: 250, stayStill: true } })
    const played = await app.api<GroupResult[]>('POST', '/api/group/sequence', { ids: 'all', run: { name: 'Saludo', steps: [{ type: 'command', text: 'secuencia conjunta' }] } })
    expect(played.find(r => r.id === off.id)!.outcome).toBe('rejected')
    for (const b of bots) await mc.waitLog(new RegExp(`<${b.username}> secuencia conjunta`))

    await group(ids, a, { type: 'dropItem', slot: 36, all: true }, 400)
    await group([off.id], off.id, { type: 'chat', text: 'x' }, 409)
    await app.api('POST', '/api/bots/bulk', { ids: 'all', action: 'stop' })
    for (const id of ids) expect(app.manager.get(id).resourceCount).toBe(0)
  }, 120_000)
})
