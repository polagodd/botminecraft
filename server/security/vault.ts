import { spawnSync } from 'node:child_process'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { logger } from '../utils/logger.ts'

const PREFIX = 'enc:v1:'

/** Protege la clave maestra con DPAPI: solo este usuario de Windows en esta PC puede abrirla. Script fijo, datos por stdin. */
function dpapi (mode: 'Protect' | 'Unprotect', input: Buffer): Buffer {
  const script = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${mode}($b,$null,'CurrentUser')))`
  const exe = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const r = spawnSync(exe, ['-NoProfile', '-NonInteractive', '-Command', script], { input: input.toString('base64'), encoding: 'utf8', windowsHide: true, timeout: 30_000 })
  if (r.status !== 0 || !r.stdout) throw new Error(`DPAPI ${mode} falló: ${r.stderr || r.error?.message || 'sin salida'}`)
  return Buffer.from(r.stdout.trim(), 'base64')
}

export class Vault {
  private readonly key: Buffer
  constructor (key: Buffer) {
    if (key.length !== 32) throw new Error('La clave debe tener 32 bytes')
    this.key = key
  }

  static open (dataDir: string): Vault {
    const file = path.join(dataDir, 'master.key')
    const win = process.platform === 'win32'
    if (existsSync(file)) {
      try {
        const raw = readFileSync(file)
        return new Vault(win ? dpapi('Unprotect', raw) : raw)
      } catch (e) {
        const backup = `${file}.unreadable-${Date.now()}`
        renameSync(file, backup)
        logger.warn(`No se pudo abrir la clave de cifrado (¿otra PC u otro usuario?). Se guardó en ${backup}; hay que volver a cargar contraseñas e iniciar sesión en Microsoft.`, e)
      }
    }
    const key = randomBytes(32)
    writeFileSync(file, win ? dpapi('Protect', key) : key, { mode: 0o600 })
    return new Vault(key)
  }

  encrypt (plain: string): string {
    const iv = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', this.key, iv)
    const body = Buffer.concat([c.update(plain, 'utf8'), c.final()])
    return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')
  }

  /** Devuelve null si el valor no se puede descifrar con la clave actual. */
  decrypt (value: string): string | null {
    if (!value.startsWith(PREFIX)) return null
    try {
      const b = Buffer.from(value.slice(PREFIX.length), 'base64')
      const d = createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12))
      d.setAuthTag(b.subarray(12, 28))
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
    } catch { return null }
  }

  static isEncrypted (value: unknown): value is string { return typeof value === 'string' && value.startsWith(PREFIX) }
}
