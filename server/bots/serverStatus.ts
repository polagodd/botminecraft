import { resolveSrv } from 'node:dns/promises'
import { isIP } from 'node:net'
import { createRequire } from 'node:module'
import mc from 'minecraft-protocol'
import type { ServerStatus } from '../../shared/types.ts'
import { classifyError } from './disconnect.ts'
import { isSupported, protocolOf, versionForProtocol } from './versions.ts'

const require = createRequire(import.meta.url)
const chatFor = (version: string) => require('prismarine-chat')(version)

/** Resuelve registros SRV igual que el cliente oficial (solo para el puerto por defecto). */
export async function resolveTarget (host: string, port: number): Promise<{ host: string; port: number }> {
  if (port !== 25565 || isIP(host) || host === 'localhost' || !host.includes('.')) return { host, port }
  try {
    const [srv] = await resolveSrv(`_minecraft._tcp.${host}`)
    if (srv) return { host: srv.name, port: srv.port }
  } catch { /* sin registro SRV: se usa la dirección tal cual */ }
  return { host, port }
}

const PING_VERSION = '1.21.5'

export async function queryServer (host: string, port: number, version: string): Promise<ServerStatus> {
  const base: ServerStatus = {
    online: false, checkedAt: Date.now(), latency: null, versionName: null, protocol: null, resolvedVersion: null,
    supported: false, compatible: false, compatibilityNote: null, players: null, motd: null, favicon: null, error: null
  }
  try {
    const target = await resolveTarget(host, port)
    // Consultar con la versión elegida permite que ViaVersion y los proxies respondan con el protocolo que aceptan.
    const r: any = await mc.ping({ ...target, version: version === 'auto' ? PING_VERSION : version, closeTimeout: 6000, noPongTimeout: 2500 } as any)
    const protocol = Number(r?.version?.protocol)
    const known = Number.isFinite(protocol) ? versionForProtocol(protocol) : { version: null, supported: false }
    const wanted = version === 'auto' ? null : protocolOf(version)
    const versionName = String(r?.version?.name ?? '').replace(/§./g, '').slice(0, 100) || null
    let compatible: boolean; let note: string | null = null
    if (version === 'auto') {
      compatible = known.supported
      if (!compatible) note = `Mineflayer no soporta la versión del servidor (${versionName ?? known.version ?? `protocolo ${protocol}`}).`
    } else if (!isSupported(version)) {
      compatible = false; note = `Mineflayer no soporta ${version}.`
    } else {
      compatible = wanted === protocol
      if (!compatible) note = `El bot usa ${version} (protocolo ${wanted}) y el servidor anuncia ${versionName ?? 'otra versión'} (protocolo ${protocol}).`
    }
    let motd: string | null = null
    try {
      const Chat = chatFor(known.supported && known.version ? known.version : PING_VERSION)
      motd = typeof r?.description === 'string' ? r.description : new Chat(r?.description ?? '').toMotd()
    } catch { /* MOTD con formato no estándar */ }
    const online = Number(r?.players?.online); const max = Number(r?.players?.max)
    return {
      ...base, online: true, latency: typeof r?.latency === 'number' ? r.latency : null, versionName,
      protocol: Number.isFinite(protocol) ? protocol : null, resolvedVersion: known.version, supported: known.supported, compatible, compatibilityNote: note,
      players: Number.isFinite(online) && Number.isFinite(max) ? { online, max } : null, motd: motd?.slice(0, 500) ?? null,
      favicon: typeof r?.favicon === 'string' && r.favicon.length < 100_000 && /^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/.test(r.favicon) ? r.favicon : null
    }
  } catch (e) {
    return { ...base, error: classifyError(e).message }
  }
}
