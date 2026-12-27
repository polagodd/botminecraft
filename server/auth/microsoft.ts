import { createRequire } from 'node:module'
import type { Cache } from 'prismarine-auth'
import type { MicrosoftPrompt } from '../../shared/types.ts'
import type { Database } from '../db/database.ts'
import type { Vault } from '../security/vault.ts'

const require = createRequire(import.meta.url)
const { Authflow, Titles } = require('prismarine-auth') as typeof import('prismarine-auth')

/** Caché de tokens en SQLite, cifrada con la clave protegida por Windows. Nunca escribe texto plano. */
class EncryptedCache implements Cache {
  private readonly db: Database
  private readonly vault: Vault
  private readonly botId: string
  private readonly name: string
  constructor (db: Database, vault: Vault, botId: string, name: string) { this.db = db; this.vault = vault; this.botId = botId; this.name = name }

  async reset () { this.db.run('DELETE FROM auth_cache WHERE bot_id=? AND cache_name=?', this.botId, this.name) }
  async getCached () {
    const r = this.db.get('SELECT value FROM auth_cache WHERE bot_id=? AND cache_name=?', this.botId, this.name)
    const plain = r && this.vault.decrypt(r.value)
    return plain ? JSON.parse(plain) : {}
  }

  async setCached (value: unknown) {
    // Si el bot se eliminó durante el inicio de sesión, no queda dónde guardar.
    this.db.run('INSERT INTO auth_cache SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM bots WHERE id=?) ON CONFLICT DO UPDATE SET value=excluded.value',
      this.botId, this.name, this.vault.encrypt(JSON.stringify(value)), this.botId)
  }

  async setCachedPartial (value: object) { await this.setCached({ ...await this.getCached(), ...value }) }
}

export interface MinecraftSession { token: string; profile: { id: string; name: string }; certificates: unknown }

/** Inicio de sesión oficial por código de dispositivo: la contraseña se escribe solo en la web de Microsoft. */
export class MicrosoftAuth {
  private readonly db: Database
  private readonly vault: Vault
  private inFlight = new Map<string, { promise: Promise<MinecraftSession>; prompt: MicrosoftPrompt | null; listeners: Set<(p: MicrosoftPrompt) => void> }>()
  constructor (db: Database, vault: Vault) { this.db = db; this.vault = vault }

  /** Llamadas simultáneas para el mismo bot comparten un único inicio de sesión. */
  getSession (botId: string, onPrompt: (p: MicrosoftPrompt) => void): Promise<MinecraftSession> {
    const existing = this.inFlight.get(botId)
    if (existing && !(existing.prompt && existing.prompt.expiresAt < Date.now())) {
      existing.listeners.add(onPrompt)
      if (existing.prompt) onPrompt(existing.prompt)
      return existing.promise
    }
    const entry = { promise: null as unknown as Promise<MinecraftSession>, prompt: null as MicrosoftPrompt | null, listeners: new Set([onPrompt]) }
    const flow = new Authflow(botId, ({ cacheName }) => new EncryptedCache(this.db, this.vault, botId, cacheName),
      { flow: 'live', authTitle: Titles.MinecraftNintendoSwitch, deviceType: 'Nintendo' },
      code => {
        entry.prompt = { userCode: code.user_code, verificationUri: code.verification_uri, expiresAt: Date.now() + code.expires_in * 1000 }
        for (const l of entry.listeners) l(entry.prompt)
      })
    entry.promise = flow.getMinecraftJavaToken({ fetchProfile: true, fetchCertificates: true }).then(r => {
      if (!r.profile?.id) throw new Error('La cuenta de Microsoft no tiene un perfil de Minecraft Java')
      return { token: r.token, profile: { id: r.profile.id, name: r.profile.name }, certificates: r.certificates }
    }).finally(() => { if (this.inFlight.get(botId) === entry) this.inFlight.delete(botId) })
    this.inFlight.set(botId, entry)
    return entry.promise
  }

  signOut (botId: string) {
    this.inFlight.delete(botId)
    this.db.run('DELETE FROM auth_cache WHERE bot_id=?', botId)
  }

  hasSession (botId: string) { return !!this.db.get('SELECT 1 FROM auth_cache WHERE bot_id=? AND cache_name=?', botId, 'live') }
}
