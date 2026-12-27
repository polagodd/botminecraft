/** INTEGRACIÓN REAL: aplicación completa contra el servidor oficial Minecraft 1.21.5. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startApp, sleep, until, type TestApp } from './harness.ts'
import { McServer } from './mcServer.ts'

let mc: McServer; let app: TestApp
beforeAll(async () => {
  [mc, app] = await Promise.all([McServer.launch('core'), startApp()])
  await app.api('PATCH', '/api/settings', { connectSpacingMs: 0 })
}, 130_000)
afterAll(async () => { await app?.close(); await mc?.stop(); app?.cleanup() }, 40_000)

describe('conexión', () => {
  it('consulta el estado, la versión y el protocolo del servidor', async () => {
    const s = await app.api('POST', '/api/ping', { host: '127.0.0.1', port: mc.port, version: '1.21.5' })
    expect(s).toMatchObject({ online: true, protocol: 770, versionName: '1.21.5', supported: true, compatible: true, players: { online: 0, max: 50 } })
    const wrong = await app.api('POST', '/api/ping', { host: '127.0.0.1', port: mc.port, version: '1.20.4' })
    expect(wrong.compatible).toBe(false)
    expect(wrong.compatibilityNote).toContain('770')
  })

  it('conecta, informa datos en vivo y se detiene sin dejar recursos', async () => {
    const b = await app.create('Basico', mc.port)
    await app.api('POST', `/api/bots/${b.id}/start`)
    const on = await app.online(b.id)
    expect(on.live).toMatchObject({ health: 20, food: 20, gameVersion: '1.21.5', protocol: 770, dimension: 'overworld', alive: true })
    await mc.waitLog(/Basico joined the game/)
    await app.api('POST', `/api/bots/${b.id}/start`, undefined, 409)
    await app.api('POST', `/api/bots/${b.id}/stop`)
    await mc.waitLog(/Basico left the game/)
    const off = await app.bot(b.id)
    expect(off.live.status).toBe('offline')
    expect(off.live.stats).toMatchObject({ sessions: 1, disconnects: 1, errors: 0 })
    expect(app.manager.get(b.id).resourceCount).toBe(0)
  }, 40_000)

  it('detecta la versión automáticamente', async () => {
    const b = await app.create('Autover', mc.port, { version: 'auto' })
    await app.api('POST', `/api/bots/${b.id}/start`)
    expect((await app.online(b.id)).live.gameVersion).toBe('1.21.5')
    await app.api('POST', `/api/bots/${b.id}/stop`)
  }, 40_000)

  it('explica una versión incompatible y no la reintenta', async () => {
    const b = await app.create('Viejo', mc.port, { version: '1.20.4' })
    await app.plugin(b.id, 'auto-reconnect', true, { initialDelayMs: 1000 })
    await app.api('POST', `/api/bots/${b.id}/start`)
    const e = await until('error', async () => { const v = await app.bot(b.id); return v.live.status === 'error' && v })
    expect(e.live.error?.kind).toBe('permanent')
    await sleep(1500)
    expect((await app.bot(b.id)).live.status).toBe('error')
  }, 30_000)

  it('envía chat y comandos, y los recibe en la consola', async () => {
    const b = await app.create('Hablador', mc.port)
    await app.api('POST', `/api/bots/${b.id}/start`)
    await app.online(b.id)
    await app.action(b.id, { type: 'chat', text: 'hola desde la app' })
    await mc.waitLog(/<Hablador> hola desde la app/)
    mc.command('say aviso del servidor')
    await until('mensaje', async () => (await app.events(b.id)).some(e => e.message.includes('aviso del servidor')))
    expect((await app.events(b.id, 'chat')).some(e => e.message.includes('hola desde la app'))).toBe(true)
    await app.api('POST', `/api/bots/${b.id}/stop`)
  }, 40_000)
})

describe('muerte y reaparición', () => {
  it('reaparece solo, cuenta la muerte y registra causa y coordenadas', async () => {
    const b = await app.create('Mortal', mc.port)
    await app.plugin(b.id, 'auto-respawn', true, { delayMs: 800 })
    await app.api('POST', `/api/bots/${b.id}/start`)
    await app.online(b.id)
    mc.command('tp Mortal 30.5 -60 30.5')
    await until('teletransporte', async () => (await app.bot(b.id)).live.position?.x === 30.5)
    const at = Date.now()
    mc.command('kill Mortal')
    const back = await until('reaparición', async () => { const v = await app.bot(b.id); return v.live.stats.respawns === 1 && v.live.alive && v.live.lastDeath?.respawnPosition && v })
    expect(back.live.lastDeath!.respawnedAt! - back.live.lastDeath!.at).toBeGreaterThanOrEqual(780)
    expect(Date.now() - at).toBeLessThan(10_000)
    expect(back.live.lastDeath).toMatchObject({ position: { x: 30.5, z: 30.5 }, cause: expect.stringContaining('Mortal') })
    expect(back.live.lastDeath!.respawnPosition!.x).not.toBe(30.5)
    expect(back.live.stats.deaths).toBe(1)
    // Quieto después de reaparecer.
    const p = (await app.bot(b.id)).live.position; await sleep(1000)
    expect((await app.bot(b.id)).live.position).toEqual(p)

    // Desactivado en vivo: queda muerto hasta que se activa de nuevo.
    await app.plugin(b.id, 'auto-respawn', false)
    mc.command('kill Mortal')
    await until('segunda muerte', async () => (await app.bot(b.id)).live.stats.deaths === 2)
    await sleep(2000)
    expect((await app.bot(b.id)).live.alive).toBe(false)

    // Desconectarse muerto y volver no cuenta como una muerte nueva.
    await app.api('POST', `/api/bots/${b.id}/restart`)
    await app.online(b.id)
    expect((await app.bot(b.id)).live).toMatchObject({ alive: false, stats: { deaths: 2 } })
    await app.plugin(b.id, 'auto-respawn', true)
    await until('reaparición al activar', async () => (await app.bot(b.id)).live.alive)
    expect((await app.bot(b.id)).live.stats).toMatchObject({ deaths: 2, respawns: 2 })
    await app.api('POST', `/api/bots/${b.id}/stop`)
  }, 60_000)

  it('fija el punto en una cama, reaparece en ella y avisa cuando falta', async () => {
    const b = await app.create('Dormilon', mc.port)
    await app.plugin(b.id, 'auto-respawn', true, { delayMs: 200 })
    await app.api('POST', `/api/bots/${b.id}/start`)
    await app.online(b.id)
    mc.command('forceload add 50 50', 'setblock 60 -60 60 red_bed[part=foot,facing=south]', 'setblock 60 -60 61 red_bed[part=head,facing=south]', 'tp Dormilon 62.5 -60 60.5')
    await until('cama visible', async () => (await app.bot(b.id)).live.position?.x === 62.5 && (await app.api('GET', `/api/bots/${b.id}/world`)).blocks.some((x: any) => x.name === 'red_bed'))
    const set = await app.action(b.id, { type: 'interactBlock', x: 60, y: -60, z: 60 })
    expect(set).toMatchObject({ outcome: 'accepted' })
    expect(set.message).toContain('Punto de reaparición establecido')
    expect((await app.action(b.id, { type: 'interactBlock', x: 60, y: -60, z: 60 })).message).toContain('ya era')

    mc.command('tp Dormilon 20 -60 20'); await sleep(500)
    mc.command('kill Dormilon')
    const back = await until('reaparición en cama', async () => { const v = await app.bot(b.id); return v.live.stats.respawns === 1 && v.live.lastDeath?.respawnPosition && v })
    const r = back.live.lastDeath!.respawnPosition!
    expect(Math.hypot(r.x - 60.5, r.z - 61)).toBeLessThan(3)

    mc.command('setblock 60 -60 60 air', 'setblock 60 -60 61 air', 'kill Dormilon')
    await until('segunda reaparición', async () => (await app.bot(b.id)).live.stats.respawns === 2)
    await until('aviso de cama ausente', async () => (await app.events(b.id, 'respawn')).some(e => e.message.includes('cama falta')))
    await app.api('POST', `/api/bots/${b.id}/stop`)
  }, 60_000)
})
