import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const mineflayerVersions = require('mineflayer/lib/version.js') as { testedVersions: string[] }
const mcData = require('minecraft-data')

interface PcVersion { minecraftVersion: string; version: number; releaseType?: string }
const byProtocol = mcData.postNettyVersionsByProtocolVersion.pc as Record<string, PcVersion[]>
const byName = mcData.versionsByMinecraftVersion.pc as Record<string, PcVersion>

export const protocolOf = (version: string): number | null => byName[version]?.version ?? null
const testedProtocols = new Set(mineflayerVersions.testedVersions.map(protocolOf))

const compare = (a: string, b: string) => {
  const x = a.split('.').map(Number); const y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0)
  return 0
}
/** Versiones probadas por Mineflayer, más las que usan exactamente el mismo protocolo. Más nuevas primero. */
export const SUPPORTED_VERSIONS: string[] = Object.values(byName)
  .filter(v => /^\d+\.\d+(\.\d+)?$/.test(v.minecraftVersion) && testedProtocols.has(v.version))
  .map(v => v.minecraftVersion).sort(compare)
const supported = new Set(SUPPORTED_VERSIONS)
export const isSupported = (version: string) => supported.has(version)

export function versionForProtocol (protocol: number): { version: string | null; supported: boolean } {
  const releases = (byProtocol[String(protocol)] ?? []).filter(v => /^\d+\.\d+(\.\d+)?$/.test(v.minecraftVersion))
  const ok = releases.find(v => supported.has(v.minecraftVersion))
  return { version: ok?.minecraftVersion ?? releases[0]?.minecraftVersion ?? null, supported: !!ok }
}
