import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const envFile = path.join(ROOT, '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

function intEnv (name: string, fallback: number, min: number, max: number) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} debe ser un entero entre ${min} y ${max}; se recibió "${raw}"`)
  return n
}

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost'])

export interface AppConfig { host: string; port: number; dataDir: string; allowLan: boolean }

export function loadConfig (): AppConfig {
  const host = process.env.HOST || '127.0.0.1'
  const allowLan = process.env.ALLOW_LAN === 'true'
  if (!LOOPBACK.has(host) && !allowLan) {
    throw new Error(`HOST=${host} expondría el panel fuera de esta PC. El panel no tiene login; si igual lo querés, definí ALLOW_LAN=true.`)
  }
  const dataDir = path.resolve(ROOT, process.env.DATA_DIR || 'data')
  mkdirSync(dataDir, { recursive: true })
  return { host, port: intEnv('PORT', 3000, 1, 65535), dataDir, allowLan }
}
