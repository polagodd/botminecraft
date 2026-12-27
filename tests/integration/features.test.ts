/** INTEGRACIÓN REAL: plugins, inventario, mundo, movimiento y tiempo real contra Minecraft 1.21.5. */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { io, type Socket } from 'socket.io-client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { BotView, InventoryView } from '../../shared/types.ts'
import { startApp, sleep, until, type TestApp } from './harness.ts'
import { McServer } from './mcServer.ts'

let mc: McServer; let app: TestApp
beforeAll(async () => {
  [mc, app] = await Promise.all([McServer.launch('features'), startApp()])
  await app.api('PATCH', '/api/settings', { connectSpacingMs: 0 })
}, 130_000)
afterAll(async () => { await app?.close(); await mc?.stop(); app?.cleanup() }, 40_000)

async function join (name: string, extra: object = {}) {
  const b = await app.create(name, mc.port, extra)
  await app.api('POST', `/api/bots/${b.id}/start`)
  await app.online(b.id)
  return b
}
const inv = (id: string) => app.api<InventoryView>('GET', `/api/bots/${id}/inventory`)
const slotOf = async (id: string, name: string) => until(name, async () => (await inv(id)).slots.find(s => s?.name === name))

describe('inventario', () => {
  it('muestra, mueve, equipa, selecciona y suelta ítems', async () => {
    const b = await join('Mochila')
    mc.command('give Mochila diamond_sword[damage=100]', 'give Mochila iron_helmet', 'give Mochila cobblestone 32', 'give Mochila shield')
    const sword = await slotOf(b.id, 'diamond_sword')
    expect(sword).toMatchObject({ maxDurability: 1561, durabilityLeft: 1461, count: 1 })
    expect(await app.action(b.id, { type: 'moveItem', from: sword.slot, to: 20 })).toMatchObject({ outcome: 'accepted' })
    expect((await inv(b.id)).slots[20]?.name).toBe('diamond_sword')
    expect(await app.action(b.id, { type: 'equipItem', slot: (await slotOf(b.id, 'iron_helmet')).slot, destination: 'head' })).toMatchObject({ outcome: 'accepted' })
    expect(await app.action(b.id, { type: 'equipItem', slot: (await slotOf(b.id, 'shield')).slot, destination: 'off-hand' })).toMatchObject({ outcome: 'accepted' })
    // Comprobación independiente, según el servidor.
    const from = mc.output.length
    mc.command('data get entity Mochila equipment')
    expect(await mc.waitLog(/entity data/, 5000, from)).toMatch(/iron_helmet[\s\S]*shield|shield[\s\S]*iron_helmet/)
    // Un ítem que no es armadura en el slot de la cabeza: el servidor debe rechazarlo.
    const stone = await slotOf(b.id, 'cobblestone')
    expect((await app.action(b.id, { type: 'equipItem', slot: stone.slot, destination: 'legs' })).outcome).toBe('rejected')
    const again = await slotOf(b.id, 'cobblestone')
    expect(await app.action(b.id, { type: 'dropItem', slot: again.slot, all: false })).toMatchObject({ outcome: 'accepted' })
    expect((await slotOf(b.id, 'cobblestone')).count).toBe(31)
    await app.action(b.id, { type: 'selectHotbar', slot: 5 })
    expect((await app.bot(b.id)).live.quickBarSlot).toBe(5)
    await app.api('POST', `/api/bots/${b.id}/stop`)
  }, 60_000)
})

describe('mundo', () => {
  it('abre puertas y cofres, mueve ítems del cofre y respeta el alcance', async () => {
    const b = await join('Vecino')
    mc.command('tp Vecino 40.5 -60 40.5', 'setblock 42 -60 40 oak_door[half=lower,facing=east]', 'setblock 42 -59 40 oak_door[half=upper,facing=east]', 'setblock 40 -60 42 chest', 'item replace block 40 -60 42 container.0 with bread 5', 'setblock 47 -60 40 chest')
    const scan = await until('bloques', async () => { const w = await app.api('GET', `/api/bots/${b.id}/world`).catch(() => null); return w?.center.x === 40 && w.blocks.filter((x: any) => /chest|door/.test(x.name)).length >= 4 && w })
    expect(scan.grid).toHaveLength(17)
    const from = mc.output.length
    expect(await app.action(b.id, { type: 'interactBlock', x: 42, y: -60, z: 40 })).toMatchObject({ outcome: 'accepted' })
    mc.command('execute if block 42 -60 40 oak_door[open=true] run say PUERTA_ABIERTA')
    await mc.waitLog(/PUERTA_ABIERTA/, 5000, from)
    expect(await app.action(b.id, { type: 'interactBlock', x: 47, y: -60, z: 40 })).toMatchObject({ outcome: 'rejected' })
    expect(await app.action(b.id, { type: 'interactBlock', x: 40, y: -60, z: 42 })).toMatchObject({ outcome: 'accepted' })
    const open = await until('contenido', async () => { const v = await inv(b.id); return v.container?.slots[0] && v })
    expect(open.container).toMatchObject({ title: 'Chest', inventoryStart: 27, slots: expect.arrayContaining([expect.objectContaining({ name: 'bread', count: 5 })]) })
    expect(await app.action(b.id, { type: 'moveItem', from: 0, to: 30 })).toMatchObject({ outcome: 'accepted' })
    await app.action(b.id, { type: 'closeWindow' })
    expect((await slotOf(b.id, 'bread')).count).toBe(5)
    await app.api('POST', `/api/bots/${b.id}/stop`)
  }, 60_000)
})

describe('plugins', () => {
  it('Auto Eat come solo y avisa cuando no queda comida', async () => {
    const b = await app.create('Hambriento', mc.port)
    await app.plugin(b.id, 'auto-eat', true, { threshold: 19 })
    mc.command('difficulty normal')
    await app.api('POST', `/api/bots/${b.id}/start`)
    await app.online(b.id)
    mc.command('effect give Hambriento hunger 30 200')
    await until('aviso sin comida', async () => (await app.events(b.id, 'plugin')).some(e => e.message.includes('no hay comida')), 25_000)
    mc.command('effect clear Hambriento', 'give Hambriento cooked_beef 4')
    await until('comió', async () => (await app.events(b.id, 'plugin')).some(e => e.message.startsWith('Comió')), 15_000).catch(async e => { throw new Error(`${e.message}\n${(await app.events(b.id)).map(x => x.message).join('\n')}`) })
    await app.api('POST', `/api/bots/${b.id}/stop`)
  }, 70_000)

  it('Server Login responde al aviso y nunca filtra la contraseña', async () => {
    const secret = 'Cl4ve-Secreta!'
    const b = await app.create('Registrado', mc.port)
    const cfg = await app.plugin(b.id, 'server-login', true, { password: secret, delayMs: 100 })
    expect(JSON.stringify(cfg)).not.toContain(secret)
    await app.api('POST', `/api/bots/${b.id}/start`)
    await app.online(b.id)
    mc.command('tellraw Registrado "Usa /login <clave> para entrar"')
    // Vanilla no conoce /login y devuelve el comando recibido: prueba que llegó y que la respuesta se oculta.
    await until('respuesta', async () => (await app.events(b.id, 'server')).some(e => /login ••••••/.test(e.message)))
    await app.action(b.id, { type: 'chat', text: '/login otraclave' })
    const all = JSON.stringify(await app.events(b.id))
    expect(all).not.toContain(secret)
    expect((await app.events(b.id, 'command')).some(e => e.message.includes('otraclave'))).toBe(false)
    app.manager.events.flush()
    for (const f of readdirSync(app.dataDir)) expect(readFileSync(path.join(app.dataDir, f)).includes(secret), f).toBe(false)
    await app.api('POST', `/api/bots/${b.id}/stop`)
  }, 50_000)

  it('el login del formulario se guarda, registra, inicia sesión, frena ante un rechazo y se desactiva', async () => {
    const b = await app.create('ConLogin', mc.port, { serverLogin: { enabled: true, password: 'Primera1' } })
    const saved = async () => (await app.api('GET', `/api/bots/${b.id}/plugins`))['server-login']
    expect(await saved()).toMatchObject({ enabled: true, config: { password: '__SECRET_SET__' } })
    await app.plugin(b.id, 'server-login', true, { delayMs: 100 })
    // Aplicar un preset no apaga el login.
    await app.api('POST', `/api/bots/${b.id}/preset`, { presetId: 'idle' })
    expect((await saved()).enabled).toBe(true)
    await app.api('POST', `/api/bots/${b.id}/start`)
    await app.online(b.id)
    const sent = async (what: string) => (await app.events(b.id)).filter(e => e.message.includes(what)).length
    mc.command('title ConLogin title "Usa /register <clave> <clave>"')
    await until('registro por título', async () => await sent('Registro enviado') === 1)
    mc.command('tellraw ConLogin "Ahora usa /login <clave>"')
    await until('login enseguida del registro', async () => await sent('Login enviado') === 1)
    mc.command('tellraw ConLogin "Contraseña incorrecta"')
    await until('rechazo', async () => await sent('rechazó la contraseña') === 1)
    mc.command('tellraw ConLogin "Usa /login <clave>"')
    await sleep(800)
    expect(await sent('Login enviado')).toBe(1)
    const { id, live, target, ...input } = await app.bot(b.id) as any
    await app.api('PUT', `/api/bots/${id}`, { ...input, serverLogin: { enabled: true, password: 'Segunda2' } })
    mc.command('tellraw ConLogin "Usa /login <clave>"')
    await until('login con la corregida', async () => await sent('Login enviado') === 2)
    await app.api('PUT', `/api/bots/${id}`, { ...input, serverLogin: { enabled: false, password: '__SECRET_SET__' } })
    expect(await saved()).toMatchObject({ enabled: false, config: { password: '__SECRET_SET__' } })
    mc.command('tellraw ConLogin "Usa /register <clave> <clave>"')
    await sleep(800)
    expect(await sent('Registro enviado')).toBe(1)
    await app.api('PUT', `/api/bots/${id}`, { ...input, serverLogin: { enabled: true, password: '' } }, 400)
    await app.api('POST', `/api/bots/${id}/stop`)
  }, 50_000)

  it('Post Spawn ejecuta la secuencia en orden', async () => {
    const b = await app.create('Ordenado', mc.port)
    await app.plugin(b.id, 'post-spawn', true, { delayMs: 100, actions: [{ type: 'slot', slot: 3 }, { type: 'look', yaw: 90, pitch: 10 }, { type: 'wait', seconds: 0.5 }, { type: 'command', text: 'secuencia lista' }, { type: 'still' }] })
    await app.api('POST', `/api/bots/${b.id}/start`)
    await mc.waitLog(/<Ordenado> secuencia lista/, 20_000)
    await until('completada', async () => (await app.events(b.id, 'plugin')).some(e => e.message === 'Secuencia completada'))
    expect((await app.bot(b.id)).live).toMatchObject({ quickBarSlot: 3, yaw: 90, pitch: 10 })
    const from = mc.output.length
    mc.command('data get entity Ordenado Rotation')
    expect(await mc.waitLog(/entity data/, 5000, from)).toMatch(/90\.0f, (10|9\.9\d*)/)
    await app.api('POST', `/api/bots/${b.id}/stop`)
  }, 50_000)
})

describe('tiempo real', () => {
  let socket: Socket
  afterAll(() => { socket?.close() })
  it('recibe estado y eventos por WebSocket, y mueve al bot con las teclas', async () => {
    const b = await join('Caminante')
    mc.command('tp Caminante 80.5 -60 80.5 0 0')
    const views: BotView[] = []; const events: any[] = []
    socket = io(app.url, { transports: ['websocket'] })
    socket.on('bots', (v: BotView[]) => views.push(...v.filter(x => x.id === b.id)))
    socket.on('events', (e: any[]) => events.push(...e))
    await new Promise(r => socket.once('connect', () => r(null)))
    socket.emit('watch', b.id)
    await until('posición por socket', () => views.at(-1)?.live.position?.x === 80.5)
    const denied = await socket.emitWithAck('control', { botId: b.id, key: 'forward', state: true })
    expect(denied).toMatchObject({ ok: false })
    await app.plugin(b.id, 'movement', true)
    expect(await socket.emitWithAck('control', { botId: b.id, key: 'forward', state: true })).toEqual({ ok: true })
    await until('avance hacia +Z', () => views.at(-1)!.live.position!.z > 83)
    await socket.emitWithAck('control', { botId: b.id, key: 'forward', state: false })
    await sleep(800)
    const z = views.at(-1)!.live.position!.z
    await sleep(800)
    expect(Math.abs(views.at(-1)!.live.position!.z - z)).toBeLessThan(0.05)
    expect(await socket.emitWithAck('look', { botId: b.id, dyaw: 45, dpitch: 0 })).toEqual({ ok: true })
    await until('giro a la derecha', () => views.at(-1)!.live.yaw === 45)
    // Cerrar el navegador con una tecla presionada debe frenar al bot.
    await socket.emitWithAck('control', { botId: b.id, key: 'forward', state: true })
    socket.disconnect()
    await until('teclas sueltas', async () => (await app.bot(b.id)).live.controls.length === 0)
    expect((await app.bot(b.id)).live.stats.distance).toBeGreaterThan(2.5)
    expect(events.some(e => e.category === 'plugin')).toBe(true)
    await app.api('POST', `/api/bots/${b.id}/stop`)
  }, 60_000)
})
