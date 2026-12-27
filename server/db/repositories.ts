import { randomUUID } from 'node:crypto'
import type { AppSettings, BotRecord, PluginConfigMap, Preset, ServerRecord } from '../../shared/types.ts'
import type { BotInput, ServerInput } from '../../shared/schemas.ts'
import { settingsPatchSchema } from '../../shared/schemas.ts'
import type { Sequence, SequenceInput } from '../../shared/sequences.ts'
import { PLUGIN_DEFINITIONS, SECRET_MASK, normalizePluginMap, stripSecrets } from '../../shared/plugins.ts'
import { Vault } from '../security/vault.ts'
import type { Database, Row } from './database.ts'

const toBot = (r: Row): BotRecord => ({
  id: r.id, name: r.name, username: r.username, auth: r.auth, serverId: r.server_id, host: r.host, port: r.port,
  version: r.version, group: r.group_name, autoStart: !!r.auto_start, profileName: r.profile_name, profileId: r.profile_id,
  createdAt: r.created_at, updatedAt: r.updated_at
})

export class BotRepository {
  private readonly db: Database
  private readonly vault: Vault
  constructor (db: Database, vault: Vault) { this.db = db; this.vault = vault }

  list () { return this.db.all('SELECT * FROM bots ORDER BY created_at, rowid').map(toBot) }
  get (id: string) { const r = this.db.get('SELECT * FROM bots WHERE id=?', id); return r ? toBot(r) : null }

  create (b: BotInput, plugins: PluginConfigMap): BotRecord {
    const id = randomUUID(); const now = Date.now()
    this.db.transaction(() => {
      this.db.run('INSERT INTO bots (id,name,username,auth,server_id,host,port,version,group_name,auto_start,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        id, b.name, b.username, b.auth, b.serverId, b.host, b.port, b.version, b.group, b.autoStart ? 1 : 0, now, now)
      this.db.run('INSERT INTO stats (bot_id) VALUES (?)', id)
      this.writePlugins(id, plugins)
    })
    return this.get(id)!
  }

  update (id: string, b: BotInput): BotRecord | null {
    this.db.run('UPDATE bots SET name=?,username=?,auth=?,server_id=?,host=?,port=?,version=?,group_name=?,auto_start=?,updated_at=? WHERE id=?',
      b.name, b.username, b.auth, b.serverId, b.host, b.port, b.version, b.group, b.autoStart ? 1 : 0, Date.now(), id)
    return this.get(id)
  }

  setProfile (id: string, name: string | null, profileId: string | null) {
    this.db.run('UPDATE bots SET profile_name=?, profile_id=?, updated_at=? WHERE id=?', name, profileId, Date.now(), id)
  }

  delete (id: string) { this.db.run('DELETE FROM bots WHERE id=?', id) }

  /** Configuración con secretos descifrados: solo para uso interno del backend. */
  plugins (id: string): PluginConfigMap {
    const raw: Record<string, { enabled: boolean; config: Record<string, unknown> }> = {}
    for (const r of this.db.all('SELECT * FROM bot_plugins WHERE bot_id=?', id)) {
      const config = JSON.parse(r.config)
      for (const [k, v] of Object.entries(config)) if (Vault.isEncrypted(v)) config[k] = this.vault.decrypt(v) ?? ''
      raw[r.plugin_id] = { enabled: !!r.enabled, config }
    }
    return normalizePluginMap(raw)
  }

  savePlugins (id: string, plugins: PluginConfigMap) { this.db.transaction(() => this.writePlugins(id, plugins)) }

  private writePlugins (id: string, plugins: PluginConfigMap) {
    for (const def of PLUGIN_DEFINITIONS) {
      const entry = plugins[def.id]
      if (!entry) continue
      const config = { ...entry.config }
      for (const f of def.fields) if (f.type === 'secret' && config[f.key]) config[f.key] = this.vault.encrypt(String(config[f.key]))
      this.db.run('INSERT INTO bot_plugins (bot_id,plugin_id,enabled,config) VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET enabled=excluded.enabled, config=excluded.config',
        id, def.id, entry.enabled ? 1 : 0, JSON.stringify(config))
    }
  }
}

/** Reemplaza secretos por un marcador antes de enviar la configuración al navegador. */
export function maskSecrets (map: PluginConfigMap): PluginConfigMap {
  const copy = structuredClone(map)
  for (const def of PLUGIN_DEFINITIONS) for (const f of def.fields) {
    const entry = copy[def.id]
    if (f.type === 'secret' && entry?.config[f.key]) entry.config[f.key] = SECRET_MASK
  }
  return copy
}

const toServer = (r: Row): ServerRecord => ({
  id: r.id, name: r.name, host: r.host, port: r.port, version: r.version, auth: r.auth, icon: r.icon,
  defaults: JSON.parse(r.defaults), createdAt: r.created_at, updatedAt: r.updated_at
})
export class ServerRepository {
  private readonly db: Database
  constructor (db: Database) { this.db = db }
  list () { return this.db.all('SELECT * FROM servers ORDER BY created_at, rowid').map(toServer) }
  get (id: string) { const r = this.db.get('SELECT * FROM servers WHERE id=?', id); return r ? toServer(r) : null }
  create (s: ServerInput) {
    const id = randomUUID(); const now = Date.now()
    this.db.run('INSERT INTO servers VALUES (?,?,?,?,?,?,?,?,?,?)', id, s.name, s.host, s.port, s.version, s.auth, s.icon, JSON.stringify(s.defaults), now, now)
    return this.get(id)!
  }
  update (id: string, s: ServerInput) {
    this.db.run('UPDATE servers SET name=?,host=?,port=?,version=?,auth=?,icon=?,defaults=?,updated_at=? WHERE id=?',
      s.name, s.host, s.port, s.version, s.auth, s.icon, JSON.stringify(s.defaults), Date.now(), id)
    return this.get(id)
  }
  /** Antes de borrar, copia la dirección a los bots enlazados para que no apunten a datos viejos. */
  delete (id: string) {
    this.db.transaction(() => {
      this.db.run('UPDATE bots SET host=s.host, port=s.port, version=s.version FROM servers s WHERE bots.server_id=s.id AND s.id=?', id)
      this.db.run('DELETE FROM servers WHERE id=?', id)
    })
  }
}

const on = (...ids: string[]) => normalizePluginMap(Object.fromEntries(ids.map(i => [i, { enabled: true }])))
const BUILTIN: Omit<Preset, 'createdAt' | 'updatedAt' | 'builtin'>[] = [
  { id: 'idle', name: 'Idle', description: 'Permanece conectado y quieto. Solo reconecta si se corta la conexión.', icon: 'Armchair', readonly: true, plugins: on('auto-reconnect') },
  { id: 'auto-respawn', name: 'Auto Respawn', description: 'Quieto, detecta su muerte y reaparece solo. Para probar mecánicas de muerte y reaparición en servidores autorizados.', icon: 'HeartPulse', readonly: true, plugins: on('auto-respawn', 'auto-reconnect') },
  { id: 'survival', name: 'Survival', description: 'Reaparece, reconecta, come solo y acepta control manual.', icon: 'Pickaxe', readonly: true, plugins: on('auto-respawn', 'auto-reconnect', 'auto-eat', 'movement') },
  { id: 'custom', name: 'Custom', description: 'Plantilla en blanco para tu propia combinación.', icon: 'SlidersHorizontal', readonly: false, plugins: on() }
]
const toPreset = (r: Row): Preset => ({
  id: r.id, name: r.name, description: r.description, icon: r.icon, builtin: !!r.builtin, readonly: !!r.readonly,
  plugins: normalizePluginMap(JSON.parse(r.plugins)), createdAt: r.created_at, updatedAt: r.updated_at
})
type PresetInput = Pick<Preset, 'name' | 'description' | 'icon' | 'plugins'>
export class PresetRepository {
  private readonly db: Database
  constructor (db: Database) {
    this.db = db
    const now = Date.now()
    for (const p of BUILTIN) {
      db.run('INSERT INTO presets VALUES (?,?,?,?,1,?,?,?,?) ON CONFLICT DO NOTHING', p.id, p.name, p.description, p.icon, p.readonly ? 1 : 0, JSON.stringify(p.plugins), now, now)
    }
  }
  list () { return this.db.all('SELECT * FROM presets ORDER BY builtin DESC, created_at, rowid').map(toPreset) }
  get (id: string) { const r = this.db.get('SELECT * FROM presets WHERE id=?', id); return r ? toPreset(r) : null }
  create (p: PresetInput) {
    const id = randomUUID(); const now = Date.now()
    this.db.run('INSERT INTO presets VALUES (?,?,?,?,0,0,?,?,?)', id, p.name, p.description, p.icon, JSON.stringify(stripSecrets(p.plugins)), now, now)
    return this.get(id)!
  }
  update (id: string, p: PresetInput) {
    this.db.run('UPDATE presets SET name=?,description=?,icon=?,plugins=?,updated_at=? WHERE id=?', p.name, p.description, p.icon, JSON.stringify(stripSecrets(p.plugins)), Date.now(), id)
    return this.get(id)
  }
  delete (id: string) { this.db.run('DELETE FROM presets WHERE id=?', id) }
}

const toSequence = (r: Row): Sequence => ({ id: r.id, name: r.name, server: r.server, steps: JSON.parse(r.steps), createdAt: r.created_at, updatedAt: r.updated_at })
export class SequenceRepository {
  private readonly db: Database
  constructor (db: Database) { this.db = db }
  list () { return this.db.all('SELECT * FROM sequences ORDER BY name COLLATE NOCASE, rowid').map(toSequence) }
  get (id: string) { const r = this.db.get('SELECT * FROM sequences WHERE id=?', id); return r ? toSequence(r) : null }
  create (s: SequenceInput) {
    const id = randomUUID(); const now = Date.now()
    this.db.run('INSERT INTO sequences VALUES (?,?,?,?,?,?)', id, s.name, s.server, JSON.stringify(s.steps), now, now)
    return this.get(id)!
  }
  update (id: string, s: SequenceInput) {
    this.db.run('UPDATE sequences SET name=?,server=?,steps=?,updated_at=? WHERE id=?', s.name, s.server, JSON.stringify(s.steps), Date.now(), id)
    return this.get(id)
  }
  delete (id: string) { this.db.run('DELETE FROM sequences WHERE id=?', id) }
}

export const DEFAULT_SETTINGS: AppSettings = {
  maxConcurrentBots: 10, connectSpacingMs: 4000, viewDistance: 4, eventRetention: 5000,
  sidebarCollapsed: false, dashboardView: 'grid', reduceMotion: false
}
export class SettingsRepository {
  private readonly db: Database
  private cache: AppSettings
  constructor (db: Database) {
    this.db = db
    const stored: Record<string, unknown> = {}
    for (const r of db.all('SELECT * FROM settings')) {
      const v = { [r.key]: JSON.parse(r.value) }
      if (settingsPatchSchema.safeParse(v).success) Object.assign(stored, v)
    }
    this.cache = { ...DEFAULT_SETTINGS, ...stored }
  }
  get () { return this.cache }
  patch (p: Partial<AppSettings>) {
    for (const [k, v] of Object.entries(p)) this.db.run('INSERT INTO settings VALUES (?,?) ON CONFLICT DO UPDATE SET value=excluded.value', k, JSON.stringify(v))
    return (this.cache = { ...this.cache, ...p })
  }
}
