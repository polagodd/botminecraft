/** SIMULADAS: la aplicación es real, pero Microsoft y el servidor de Minecraft están reemplazados por dobles. */
import { createRequire } from 'node:module'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Cache } from 'prismarine-auth'
import path from 'node:path'
import { Database } from '../../server/db/database.ts'

const require = createRequire(import.meta.url)
const mc = require('minecraft-protocol') as any
const prismarineAuth = require('prismarine-auth') as any

const SECRET = 'TOKEN-SIMULADO-9f3a'
const microsoft = { mode: 'ok' as 'ok' | 'sinPerfil' | 'expira', logins: 0, approve: () => {} }

/** Doble de Authflow: respeta la misma interfaz y el uso de la caché, sin contactar a Microsoft. */
class FakeAuthflow {
  private readonly cache: Cache
  private readonly onCode: (c: object) => void
  constructor (username: string, cache: (o: { cacheName: string; username: string }) => Cache, _options: object, onCode: (c: object) => void) { this.cache = cache({ cacheName: 'live', username }); this.onCode = onCode }
  async getMinecraftJavaToken () {
    const saved = await this.cache.getCached() as { token?: string }
    if (!saved.token) {
      microsoft.logins++
      const approved = new Promise<void>(r => { microsoft.approve = r })
      this.onCode({ user_code: 'ABCD1234', verification_uri: 'https://www.microsoft.com/link', expires_in: 900 })
      await approved
      if (microsoft.mode === 'expira') throw new Error('Authentication failed, timed out')
      await this.cache.setCached({ token: SECRET })
    }
    if (microsoft.mode === 'sinPerfil') throw new Error('Failed to obtain profile data for Test, does the account own minecraft?')
    return { token: SECRET, profile: { id: '11111111222233334444555555555555', name: 'CuentaPrueba' }, certificates: {} }
  }
}
const realAuthflow = prismarineAuth.Authflow
prismarineAuth.Authflow = FakeAuthflow

const { startApp, until } = await import('../integration/harness.ts')

let app: Awaited<ReturnType<typeof startApp>>
let server: any
let reject: (username: string) => string = () => 'x'
beforeAll(async () => {
  app = await startApp()
  await app.api('PATCH', '/api/settings', { connectSpacingMs: 500 })
  // Servidor del propio protocolo de Minecraft, sin mundo: alcanza para probar el inicio de sesión y los rechazos.
  server = mc.createServer({ 'online-mode': false, host: '127.0.0.1', port: 0, version: '1.21.5', keepAlive: false, hideErrors: true })
  // Rechaza durante el login, igual que el servidor oficial con la lista blanca o los baneos.
  server.prependListener('connection', (c: any) => c.prependListener('login_start', (p: any) => c.end('', JSON.stringify({ translate: reject(p.username), with: ['x'] }))))
  await new Promise(r => server.once('listening', r))
})
afterAll(async () => { server?.close(); await app?.close(); app?.cleanup(); prismarineAuth.Authflow = realAuthflow })
const port = () => server.socketServer.address().port
/** Lee el archivo real en disco, como lo haría cualquiera con acceso a la carpeta. */
const db = () => ({ get: (sql: string, id: string) => { const d = new Database(path.join(app.dataDir, 'manager.db')); try { return d.get(sql, id) } finally { d.close() } } })

describe('cuenta Microsoft (simulada)', () => {
  it('muestra el código, usa el perfil real, cifra los tokens y reutiliza la sesión', async () => {
    microsoft.mode = 'ok'
    const names: string[] = []
    reject = name => { names.push(name); return 'multiplayer.disconnect.kicked' }
    const b = await app.create('etiqueta', port(), { auth: 'microsoft' })
    await app.plugin(b.id, 'auto-reconnect', false)
    await app.api('POST', `/api/bots/${b.id}/start`)
    const waiting = await until('código', async () => { const v = await app.bot(b.id); return v.live.microsoft && v })
    expect(waiting.live.status).toBe('authenticating')
    expect(waiting.live.microsoft).toMatchObject({ userCode: 'ABCD1234', verificationUri: 'https://www.microsoft.com/link' })
    microsoft.approve()
    await until('llegada al servidor', () => names.length === 1)
    expect(names).toEqual(['CuentaPrueba'])
    const row = db().get('SELECT value FROM auth_cache WHERE bot_id=?', b.id)
    expect(row!.value).not.toContain(SECRET)
    await until('desconexión', async () => (await app.bot(b.id)).live.status === 'error')
    await app.api('POST', `/api/bots/${b.id}/start`)
    await until('segunda llegada', () => names.length === 2)
    expect(microsoft.logins).toBe(1)
    await app.api('POST', `/api/bots/${b.id}/stop`)
    expect(JSON.stringify([await app.bot(b.id), await app.events(b.id)])).not.toContain(SECRET)
    await app.api('POST', `/api/bots/${b.id}/microsoft/signout`)
    expect(db().get('SELECT value FROM auth_cache WHERE bot_id=?', b.id)).toBeUndefined()
  })

  it.each(['expira', 'sinPerfil'] as const)('detiene el bot sin reintentar: %s', async mode => {
    microsoft.mode = mode
    const b = await app.create(`caso_${mode}`, port(), { auth: 'microsoft' })
    await app.plugin(b.id, 'auto-reconnect', true)
    await app.api('POST', `/api/bots/${b.id}/start`)
    await until('código', async () => (await app.bot(b.id)).live.microsoft)
    microsoft.approve()
    const failed = await until('error', async () => { const v = await app.bot(b.id); return v.live.status === 'error' && v })
    expect(failed.live.error).toMatchObject({ kind: 'auth' })
    expect(failed.live.microsoft).toBeNull()
  })

  it('detener durante la espera del código deja el bot apagado', async () => {
    microsoft.mode = 'ok'
    const b = await app.create('cancela', port(), { auth: 'microsoft' })
    await app.api('POST', `/api/bots/${b.id}/start`)
    await until('código', async () => (await app.bot(b.id)).live.microsoft)
    await app.api('POST', `/api/bots/${b.id}/stop`)
    let joined = false; reject = () => { joined = true; return 'x' }
    microsoft.approve()
    await new Promise(r => setTimeout(r, 1200))
    expect((await app.bot(b.id)).live.status).toBe('offline')
    expect(joined).toBe(false)
  })
})

describe('rechazos del servidor (simulados)', () => {
  it.each([
    ['multiplayer.disconnect.not_whitelisted', 'permanent'],
    ['multiplayer.disconnect.banned.reason', 'banned'],
    ['multiplayer.disconnect.unverified_username', 'auth']
  ])('%s no se reintenta', async (translate, kind) => {
    let attempts = 0
    reject = () => { attempts++; return translate }
    const b = await app.create(`r_${kind}`, port())
    await app.plugin(b.id, 'auto-reconnect', true, { initialDelayMs: 1000, maxDelayMs: 1000 })
    await app.api('POST', `/api/bots/${b.id}/start`)
    const v = await until('error', async () => { const x = await app.bot(b.id); return x.live.status === 'error' && x })
    expect(v.live.error?.kind).toBe(kind)
    await new Promise(r => setTimeout(r, 1800))
    expect(attempts).toBe(1)
  })
})
