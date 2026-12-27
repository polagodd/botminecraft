import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { BotRecord } from '../../shared/types.ts'
import { defaultSkin } from './assets.ts'

export function offlineUuid (name: string) {
  const h = createHash('md5').update(`OfflinePlayer:${name}`).digest()
  h[6] = (h[6]! & 0x0f) | 0x30
  h[8] = (h[8]! & 0x3f) | 0x80
  return h.toString('hex')
}

const DAY = 86_400_000
/** Descarga una única vez la textura de una cabeza desde el servidor oficial de Mojang. */
export async function headTextureFile (hash: string, dataDir: string): Promise<Buffer | null> {
  const dir = path.join(dataDir, 'skins', 'heads'); const file = path.join(dir, `${hash}.png`)
  if (existsSync(file)) return readFile(file)
  try {
    const r = await fetch(`https://textures.minecraft.net/texture/${hash}`, { signal: AbortSignal.timeout(5000), redirect: 'error' })
    const png = Buffer.from(await r.arrayBuffer())
    if (!r.ok || png.length > 200_000 || png.readUInt32BE(0) !== 0x89504e47) return null
    mkdirSync(dir, { recursive: true })
    await writeFile(file, png)
    return png
  } catch { return null }
}

/** Cuentas premium: skin real desde Mojang, en caché. Offline: la skin por defecto que asigna el juego, sin tráfico externo. */
export async function skinFor (bot: BotRecord, dataDir: string): Promise<Buffer | null> {
  const id = bot.profileId?.replaceAll('-', '')
  if (bot.auth === 'microsoft' && id && /^[0-9a-f]{32}$/.test(id)) {
    const dir = path.join(dataDir, 'skins'); const file = path.join(dir, `${id}.png`)
    if (existsSync(file) && Date.now() - statSync(file).mtimeMs < DAY) return readFile(file)
    try {
      const signal = AbortSignal.timeout(5000)
      const profile = await (await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${id}`, { signal })).json() as any
      const encoded = profile.properties?.find((p: any) => p.name === 'textures')?.value
      const url = new URL(JSON.parse(Buffer.from(encoded, 'base64').toString()).textures.SKIN.url)
      if (url.hostname === 'textures.minecraft.net') {
        url.protocol = 'https:'
        const png = Buffer.from(await (await fetch(url, { signal })).arrayBuffer())
        mkdirSync(dir, { recursive: true })
        await writeFile(file, png)
        return png
      }
    } catch { if (existsSync(file)) return readFile(file) }
  }
  const fallback = defaultSkin(id && id.length === 32 ? id : offlineUuid(bot.username))
  return fallback && existsSync(fallback) ? readFile(fallback) : null
}
