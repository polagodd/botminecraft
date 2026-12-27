/** UNITARIAS: lógica aislada, sin red ni servidor de Minecraft. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { isTrustedRequest } from '../../server/api/security.ts'
import { ConnectionGate } from '../../server/bots/connectionGate.ts'
import { classifyError, classifyKick, flattenReason } from '../../server/bots/disconnect.ts'
import { SUPPORTED_VERSIONS, isSupported, versionForProtocol } from '../../server/bots/versions.ts'
import { loadConfig } from '../../server/config.ts'
import { Database } from '../../server/db/database.ts'
import { EventStore } from '../../server/db/events.ts'
import { MIGRATIONS } from '../../server/db/migrations.ts'
import { StatsStore } from '../../server/db/stats.ts'
import { backoffDelay } from '../../server/plugins/builtin/autoReconnect.ts'
import { PLUGIN_FACTORIES } from '../../server/plugins/registry.ts'
import { Redactor } from '../../server/security/redactor.ts'
import { Vault } from '../../server/security/vault.ts'
import { defaultSkin, findTexture } from '../../server/utils/assets.ts'
import { offlineUuid } from '../../server/utils/skins.ts'
import { PLUGIN_DEFINITIONS, defaultPluginConfig, normalizePluginMap, pluginConfigSchema } from '../../shared/plugins.ts'
import { nameMatches, sequenceInputSchema, STEP_INFO, stepSchema } from '../../shared/sequences.ts'
import { actionSchema, botInputSchema, hostSchema, presetInputSchema } from '../../shared/schemas.ts'

const dir = mkdtempSync(path.join(os.tmpdir(), 'mbm-unit-'))
afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

describe('desconexiones', () => {
  it.each([
    [{ translate: 'multiplayer.disconnect.banned.reason', with: ['x'] }, 'banned'],
    ['{"text":"You are banned from this server!"}', 'banned'],
    [{ translate: 'multiplayer.disconnect.not_whitelisted' }, 'permanent'],
    [{ translate: 'multiplayer.disconnect.unverified_username' }, 'auth'],
    [{ translate: 'multiplayer.disconnect.outdated_client', with: ['1.21.5'] }, 'permanent'],
    [{ translate: 'multiplayer.disconnect.duplicate_login' }, 'permanent'],
    [{ translate: 'multiplayer.disconnect.server_shutdown' }, 'transient'],
    ['Connection throttled! Please wait before reconnecting.', 'transient'],
    [{ type: 'compound', value: { translate: { type: 'string', value: 'multiplayer.disconnect.banned' } } }, 'banned'],
    ['Fuera', 'kicked']
  ])('clasifica %j como %s', (reason, kind) => { const t = flattenReason(reason); expect(classifyKick(t, t).kind).toBe(kind) })
  it('distingue errores de red, versión y cuenta', () => {
    expect(classifyError(Object.assign(new Error('x'), { code: 'ECONNREFUSED' })).kind).toBe('transient')
    expect(classifyError(new Error("Server version '26.4' is not supported")).kind).toBe('permanent')
    expect(classifyError(new Error('does the account own minecraft?')).kind).toBe('auth')
  })
  it('aplica backoff progresivo con tope', () => {
    const c = { initialDelayMs: 1000, multiplier: 2, maxDelayMs: 5000 }
    expect([1, 2, 3, 4, 50].map(n => backoffDelay(n, c))).toEqual([1000, 2000, 4000, 5000, 5000])
  })
  it('espacia conexiones al mismo servidor, no entre servidores', () => {
    const g = new ConnectionGate(() => 4000)
    expect([g.reserve('a', 1, 0), g.reserve('A', 1, 0), g.reserve('b', 1, 0), g.reserve('a', 1, 20_000)]).toEqual([0, 4000, 0, 0])
  })
})

describe('credenciales', () => {
  it('cifra con autenticación y detecta alteraciones', () => {
    const v = new Vault(Buffer.alloc(32, 7)); const e = v.encrypt('secreto')
    expect(e).not.toContain('secreto'); expect(v.decrypt(e)).toBe('secreto'); expect(v.encrypt('secreto')).not.toBe(e)
    expect(v.decrypt(`${e.slice(0, -4)}AAAA`)).toBeNull()
    expect(new Vault(Buffer.alloc(32, 8)).decrypt(e)).toBeNull()
  })
  it('reabre la clave protegida por Windows y tolera un archivo dañado', () => {
    const e = Vault.open(dir).encrypt('hola')
    expect(Vault.open(dir).decrypt(e)).toBe('hola')
    writeFileSync(path.join(dir, 'master.key'), 'basura')
    if (process.platform === 'win32') expect(Vault.open(dir).decrypt(e)).toBeNull()
  }, 60_000)
  it('oculta contraseñas en textos y comandos', () => {
    const r = new Redactor(); r.setSecrets(['abc', 'abc123'])
    expect(r.redact('clave abc123 y abc')).toBe('clave •••••• y ••••••')
    expect(r.redactCommand('/authme:login otra')).toBe('/authme:login ••••••')
    expect(r.redactCommand('/tp 1 2 3')).toBe('/tp 1 2 3')
    expect(r.redactDeep({ a: ['abc'] })).toEqual({ a: ['••••••'] })
  })
})

describe('validación y seguridad', () => {
  it('rechaza orígenes y hosts ajenos', () => {
    expect(isTrustedRequest({ host: 'localhost:3000', origin: 'http://localhost:3000' }, false)).toBe(true)
    expect(isTrustedRequest({ host: 'localhost:3000' }, false)).toBe(true)
    expect(isTrustedRequest({ host: 'localhost:3000', origin: 'http://otro.com' }, false)).toBe(false)
    expect(isTrustedRequest({ host: 'localhost:3000', origin: 'http://localhost:8080' }, false)).toBe(false)
    expect(isTrustedRequest({ host: 'rebind.com:3000', origin: 'http://rebind.com:3000' }, false)).toBe(false)
  })
  it('no se expone a la red sin confirmación explícita', () => {
    const old = { ...process.env }
    try {
      Object.assign(process.env, { HOST: '0.0.0.0', DATA_DIR: dir }); expect(() => loadConfig()).toThrow('ALLOW_LAN')
      process.env.HOST = '127.0.0.1'; process.env.PORT = 'abc'; expect(() => loadConfig()).toThrow('PORT')
    } finally { process.env = old }
  })
  it('valida direcciones, usuarios y acciones', () => {
    for (const ok of ['localhost', 'play.example.com', '10.0.0.1', '::1', 'mi_server.net']) expect(hostSchema.safeParse(ok).success, ok).toBe(true)
    for (const bad of ['', 'a b', 'http://x.com', 'x.com:25565', 'x;calc', '-x']) expect(hostSchema.safeParse(bad).success, bad).toBe(false)
    const bot = { name: 'a', username: 'Steve', auth: 'offline', serverId: null, host: 'localhost', port: 25565, version: 'auto', group: '', autoStart: false }
    expect(botInputSchema.parse(bot).group).toBeNull()
    expect(botInputSchema.safeParse({ ...bot, username: 'con espacio' }).success).toBe(false)
    expect(actionSchema.safeParse({ type: 'chat', text: 'a\nb' }).success).toBe(false)
  })
})

describe('plugins', () => {
  it('cada definición tiene implementación y valores por defecto válidos', () => {
    expect(Object.keys(PLUGIN_FACTORIES).sort()).toEqual(PLUGIN_DEFINITIONS.map(p => p.id).sort())
    for (const d of PLUGIN_DEFINITIONS) expect(pluginConfigSchema(d).safeParse(defaultPluginConfig(d)).success, d.id).toBe(true)
  })
  it('importa presets parciales y rechaza plugins o valores inválidos', () => {
    const p = presetInputSchema.parse({ name: 'x', plugins: { 'auto-eat': { enabled: true, config: { threshold: 10 } } } })
    expect(p.plugins['auto-eat']).toMatchObject({ enabled: true, config: { threshold: 10, restoreSlot: true } })
    expect(p.plugins['auto-respawn']!.enabled).toBe(false)
    expect(presetInputSchema.safeParse({ name: 'x', plugins: { otro: { enabled: true, config: {} } } }).success).toBe(false)
    expect(presetInputSchema.safeParse({ name: 'x', plugins: { 'auto-eat': { enabled: true, config: { threshold: 99 } } } }).success).toBe(false)
    expect(normalizePluginMap({ 'auto-eat': { config: { threshold: 'x' } } })['auto-eat']!.config.threshold).toBe(14)
  })
})

describe('versiones y recursos', () => {
  it('soporta 1.21.5 y reconoce protocolos', () => {
    expect(isSupported('1.21.5')).toBe(true)
    expect(versionForProtocol(770)).toEqual({ version: '1.21.5', supported: true })
    expect(versionForProtocol(999_999)).toEqual({ version: null, supported: false })
    expect(SUPPORTED_VERSIONS.every(isSupported)).toBe(true)
  })
  it('encuentra texturas sin permitir rutas arbitrarias', async () => {
    expect(await findTexture('1.21.5', 'item', 'diamond_sword')).toMatch(/diamond_sword\.png$/)
    expect(await findTexture('1.21.5', 'item', 'stone')).toMatch(/stone\.png$/)
    expect(await findTexture('1.21.5', 'block', 'grass_block')).toMatch(/grass_block_top\.png$/)
    expect(await findTexture('1.21.5', 'item', '../../x')).toBeNull()
  })
  it('calcula el UUID offline como el servidor', () => {
    expect(offlineUuid('Notch')).toBe('b50ad385829d3141a2167e7d7539ba7f')
    expect(defaultSkin(offlineUuid('Notch'))).toMatch(/\.png$/)
  })
})

describe('base de datos', () => {
  const db = new Database(path.join(dir, 't.db'))
  afterAll(() => db.close())
  const add = (id: string) => { db.run("INSERT INTO bots (id,name,username,auth,host,port,version,created_at,updated_at) VALUES (?,'n','u','offline','h',1,'auto',0,0)", id); db.run('INSERT INTO stats (bot_id) VALUES (?)', id) }
  it('aplica migraciones una sola vez', () => {
    const again = new Database(path.join(dir, 't.db'))
    expect(again.all('SELECT * FROM migrations')).toHaveLength(MIGRATIONS.length); again.close()
  })
  it('pagina, busca, filtra y recorta eventos', () => {
    add('a'); const ev = new EventStore(db, () => 50)
    for (let i = 0; i < 80; i++) ev.append('a', i % 2 ? 'chat' : 'server', 'info', `mensaje ${i} 100%`)
    const p1 = ev.query({ botId: 'a', limit: 30 }); expect(p1.hasMore).toBe(true); expect(p1.events.at(-1)!.message).toContain('79')
    expect(ev.query({ botId: 'a', before: p1.events[0]!.id, limit: 30 }).events.at(-1)!.message).toContain('49')
    expect(ev.query({ botId: 'a', category: ['chat'], limit: 100 }).events).toHaveLength(40)
    expect(ev.query({ botId: 'a', search: '9 100%', limit: 100 }).events).toHaveLength(8)
    ev.prune(); expect(ev.query({ botId: 'a', limit: 500 }).events).toHaveLength(50); ev.close()
  })
  it('frena una avalancha de mensajes', () => {
    const ev = new EventStore(db, () => 5000); ev.clear('a'); let n = 0; ev.on('event', () => n++)
    for (let i = 0; i < 1000; i++) ev.append('a', 'chat', 'info', 'spam')
    expect(n).toBeLessThanOrEqual(200); ev.close()
  })
  it('acumula estadísticas por hora, día y semana', () => {
    add('s'); const st = new StatsStore(db); st.add('s', { deaths: 2, distance: 1.5 }); st.add('s', { deaths: 1 })
    for (const [r, len] of [['hour', 24], ['day', 14], ['week', 12]] as const) { const b = st.series(r, 's'); expect(b).toHaveLength(len); expect(b.at(-1)).toMatchObject({ deaths: 3, distance: 1.5 }) }
    st.close(); const again = new StatsStore(db); expect(again.get('s').deaths).toBe(3); again.close()
  })
})

describe('secuencias', () => {
  it('reconoce nombres con colores, acentos y tipografías decorativas', () => {
    expect(nameMatches('§a§lSᴜʀᴠɪᴠᴀʟ §7(1.21)', 'survival')).toBe(true)
    expect(nameMatches('§#ffaa00Prisión', 'PRISION')).toBe(true)
    expect(nameMatches('Skywars', 'bedwars')).toBe(false)
  })
  it('rechaza contraseñas y pasos incompletos', () => {
    const cmd = (text: string) => stepSchema.safeParse({ type: 'command', text }).success
    expect(['/login clave1', '/register a a', '/authme:login clave1', '/changepassword a b'].some(cmd)).toBe(false)
    expect(['/server survival', '/lobby', '/login', 'hola'].every(cmd)).toBe(true)
    expect(stepSchema.safeParse(STEP_INFO.find.make()).success).toBe(false)
    expect(stepSchema.safeParse({ ...STEP_INFO.find.make(), name: 'Survival' }).success).toBe(true)
    expect(sequenceInputSchema.safeParse({ name: 'x', server: null, steps: [] }).success).toBe(false)
  })
})
