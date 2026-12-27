/** INTEGRACIÓN REAL: reconexión, expulsiones, varios bots, aislamiento de fallos y persistencia. */
import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startApp, sleep, until, type TestApp } from './harness.ts'
import { McServer } from './mcServer.ts'

let mc: McServer; let app: TestApp
beforeAll(async () => {
  [mc, app] = await Promise.all([McServer.launch('resilience'), startApp()])
  await app.api('PATCH', '/api/settings', { connectSpacingMs: 0 })
}, 130_000)
afterAll(async () => { await app?.close(); await mc?.stop(); app?.cleanup() }, 40_000)

const status = async (id: string) => (await app.bot(id)).live.status

describe('desconexiones', () => {
  it('reconecta después de un kick, pero no después de un baneo', async () => {
    const b = await app.create('Expulsado', mc.port)
    await app.plugin(b.id, 'auto-reconnect', true, { initialDelayMs: 1000 })
    await app.api('POST', `/api/bots/${b.id}/start`)
    await app.online(b.id)
    await sleep(1500) // Durante la descarga inicial de chunks, Windows puede descartar el motivo sin leer.
    mc.command('kick Expulsado prueba de kick')
    await until('en espera', async () => (await status(b.id)) === 'reconnecting')
    expect((await app.bot(b.id)).live.error?.message).toContain('prueba de kick')
    await app.online(b.id)
    expect((await app.bot(b.id)).live.stats).toMatchObject({ reconnects: 1, sessions: 2, disconnects: 1 })
    await sleep(1500)
    mc.command('ban Expulsado por prueba')
    const banned = await until('baneado', async () => { const v = await app.bot(b.id); return v.live.status === 'error' && v })
    expect(banned.live.error?.kind).toBe('banned')
    await sleep(2000)
    expect(await status(b.id)).toBe('error')
    // También si intenta entrar estando baneado.
    await app.api('POST', `/api/bots/${b.id}/start`)
    await until('rechazo', async () => (await status(b.id)) === 'error')
    expect((await app.bot(b.id)).live.error?.kind).toBe('banned')
  }, 60_000)

  it('detener cancela una reconexión pendiente', async () => {
    const b = await app.create('Cancelado', mc.port)
    await app.plugin(b.id, 'auto-reconnect', true, { initialDelayMs: 3000 })
    await app.api('POST', `/api/bots/${b.id}/start`)
    await app.online(b.id)
    mc.command('kick Cancelado')
    await until('en espera', async () => (await status(b.id)) === 'reconnecting')
    await app.api('POST', `/api/bots/${b.id}/stop`)
    await sleep(3500)
    expect(await status(b.id)).toBe('offline')
    expect(app.manager.get(b.id).resourceCount).toBe(0)
  }, 40_000)
})

describe('varios bots', () => {
  it('administra 8 a la vez, aísla el fallo de uno y sobrevive al reinicio del servidor', async () => {
    const bots = []
    for (let i = 1; i <= 8; i++) {
      const b = await app.create(`Grupo${i}`, mc.port, { group: 'equipo' })
      await app.plugin(b.id, 'auto-reconnect', true, { initialDelayMs: 2000, multiplier: 1.2, maxAttempts: 30 })
      bots.push(b)
    }
    const ids = bots.map(b => b.id)
    expect((await app.api('POST', '/api/bots/bulk', { ids, action: 'start' })).every((r: any) => r.ok)).toBe(true)
    await Promise.all(ids.map(id => app.online(id)))

    // Error arrojado dentro de un plugin: queda en ese plugin.
    const victim = app.manager.get(ids[0]!)
    victim.bot!.food = 5
    victim.bot!.inventory.items = () => { throw new Error('fallo inducido') }
    await app.plugin(ids[0]!, 'auto-eat', true)
    await until('plugin en error', async () => (await app.bot(ids[0]!)).live.plugins.find(p => p.id === 'auto-eat')?.state === 'error')
    expect(await status(ids[0]!)).toBe('online')
    await app.api('POST', `/api/bots/${ids[0]}/stop`)
    expect(await Promise.all(ids.slice(1).map(status))).toEqual(Array(7).fill('online'))

    await mc.restart()
    await Promise.all(ids.slice(1).map(id => until(`${id} reconectado`, async () => (await status(id)) === 'online', 45_000)))
    expect((await app.bot(ids[1]!)).live.stats.reconnects).toBe(1)
    await app.api('POST', '/api/bots/bulk', { ids: 'all', action: 'stop' })
    expect(ids.map(id => app.manager.get(id).resourceCount)).toEqual(Array(8).fill(0))
  }, 120_000)

  it('un error que escapa de Mineflayer detiene solo al bot que lo causó', async () => {
    const child = path.resolve(import.meta.dirname, 'strayChild.ts')
    const { stdout } = await promisify(execFile)(process.execPath, ['--disable-warning=ExperimentalWarning', child, String(mc.port)], { timeout: 40_000 })
    expect(JSON.parse(stdout.trim().split('\n').at(-1)!)).toEqual({ victim: 'offline', other: 'online', logged: true })
  }, 45_000)

  it('respeta el límite simultáneo y rechaza el mismo usuario dos veces', async () => {
    await app.api('PATCH', '/api/settings', { maxConcurrentBots: 1 })
    const a = await app.create('Gemelo', mc.port); const b = await app.create('Gemelo', mc.port)
    await app.api('POST', `/api/bots/${a.id}/start`)
    await app.api('POST', `/api/bots/${b.id}/start`, undefined, 409)
    await app.api('PATCH', '/api/settings', { maxConcurrentBots: 10 })
    const err = await app.api('POST', `/api/bots/${b.id}/start`, undefined, 409)
    expect(err.error).toContain('mismo usuario')
    await app.api('POST', `/api/bots/${a.id}/stop`)
  }, 30_000)
})

describe('persistencia', () => {
  it('conserva bots, plugins, secretos, estadísticas y eventos al reiniciar', async () => {
    const b = await app.create('Memorioso', mc.port, { autoStart: true })
    await app.plugin(b.id, 'server-login', true, { password: 'persistente' })
    await app.api('POST', `/api/bots/${b.id}/start`)
    await app.online(b.id)
    await sleep(1500)
    await app.close()
    app = await startApp(app.dataDir)
    const back = await app.bot(b.id)
    expect(back.live.stats).toMatchObject({ sessions: 1, disconnects: 1 })
    expect(back.live.stats.uptimeMs).toBeGreaterThan(1000)
    expect(app.manager.bots.plugins(b.id)['server-login']!.config.password).toBe('persistente')
    expect((await app.events(b.id, 'connection')).length).toBeGreaterThan(1)
    app.manager.autoStart()
    await app.online(b.id)
  }, 60_000)
})
