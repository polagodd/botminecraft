import type { BotError } from '../../shared/types.ts'

/** Extrae claves de traducción y texto de un motivo de kick (JSON, NBT o cadena). */
export function flattenReason (reason: unknown): string {
  let v: any = reason
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { return v } }
  const out: string[] = []
  const walk = (n: any, depth: number) => {
    if (n == null || depth > 12) return
    if (typeof n === 'string') { out.push(n); return }
    if (typeof n === 'number') return
    if (Array.isArray(n)) { n.forEach(x => walk(x, depth + 1)); return }
    if (typeof n === 'object') {
      // NBT sin simplificar: { type, value }
      if ('type' in n && 'value' in n && Object.keys(n).length <= 3) { walk(n.value, depth + 1); return }
      for (const k of ['translate', 'text', '', 'with', 'extra']) if (k in n) walk(n[k], depth + 1)
    }
  }
  walk(v, 0)
  return out.filter(Boolean).join(' ').replace(/§./g, '').trim()
}

const has = (t: string, ...patterns: RegExp[]) => patterns.some(p => p.test(t))

/** @param raw claves + texto crudo, para clasificar  @param shown texto legible */
export function classifyKick (raw: string, shown: string): BotError {
  const t = `${raw} ${shown}`
  const message = shown || raw || 'Expulsado sin motivo'
  if (has(t, /disconnect\.(ip_)?banned/i, /\b(ip[- ]?)?bann?ed\b/i, /\bbanead[oa]\b/i, /\bblacklist/i)) {
    return { kind: 'banned', message, hint: 'El servidor bloqueó esta cuenta. No se va a reintentar.' }
  }
  if (has(t, /not_whitelisted/i, /white-?list/i, /lista blanca/i)) {
    return { kind: 'permanent', message, hint: 'Pedile a un administrador que agregue el bot a la whitelist.' }
  }
  if (has(t, /unverified_username/i, /failed to verify username/i, /not authenticated with minecraft/i, /invalid session/i, /premium account/i)) {
    return { kind: 'auth', message, hint: 'El servidor verifica las cuentas con Microsoft: cambiá la autenticación del bot a Microsoft.' }
  }
  if (has(t, /outdated_(client|server)/i, /disconnect\.incompatible/i, /outdated (client|server)/i, /please use (minecraft )?\d/i)) {
    return { kind: 'permanent', message, hint: 'La versión del bot no coincide con la del servidor. Elegí otra versión o usá la detección automática.' }
  }
  if (has(t, /duplicate_login/i, /logged in from another location/i, /name_taken/i)) {
    return { kind: 'permanent', message, hint: 'Hay otra sesión abierta con esta misma cuenta.' }
  }
  if (has(t, /server_shutdown/i, /server closed/i, /restart/i, /server_full/i, /server is full/i, /throttled/i, /please wait/i, /timed? ?out/i, /slow_login/i)) {
    return { kind: 'transient', message, hint: null }
  }
  return { kind: 'kicked', message, hint: null }
}

const NETWORK: Record<string, [string, string | null]> = {
  ECONNREFUSED: ['El servidor rechazó la conexión', 'Revisá la dirección y el puerto, y que el servidor esté encendido.'],
  ENOTFOUND: ['No se encontró esa dirección', 'Revisá que el dominio esté bien escrito y que haya Internet.'],
  EAI_AGAIN: ['Falló la resolución del dominio', 'Revisá la conexión a Internet.'],
  ETIMEDOUT: ['El servidor no respondió a tiempo', 'Puede estar apagado o detrás de un firewall.'],
  ECONNRESET: ['El servidor cortó la conexión', null],
  ECONNABORTED: ['Se cortó la conexión con el servidor', null],
  EHOSTUNREACH: ['No hay ruta hacia el servidor', 'Revisá la red.'],
  ENETUNREACH: ['No hay conexión de red', 'Revisá la red.'],
  EPIPE: ['El servidor cortó la conexión', null]
}

export function classifyError (err: any): BotError {
  const inner = err?.errors?.[0]
  const code: string | undefined = err?.code ?? inner?.code
  const msg = String(err?.message || inner?.message || err)
  const net = code && NETWORK[code]
  if (net) return { kind: 'transient', message: `${net[0]} (${code})`, hint: net[1] }
  if (/ETIMEDOUT|timed out/i.test(msg)) return { kind: 'transient', message: NETWORK.ETIMEDOUT![0], hint: NETWORK.ETIMEDOUT![1] }
  if (/not supported|unsupported protocol|no data (available )?for version/i.test(msg)) {
    return { kind: 'permanent', message: msg, hint: 'Mineflayer no soporta esa versión de Minecraft.' }
  }
  if (/profile|own minecraft|entitlement|microsoft|xbox|xsts|msa|authentication|invalid_grant|forbidden/i.test(msg)) {
    return { kind: 'auth', message: msg, hint: 'Volvé a iniciar sesión en Microsoft desde la configuración del bot.' }
  }
  return { kind: 'transient', message: msg, hint: null }
}
