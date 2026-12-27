import { existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
const DATA = path.join(path.dirname(require.resolve('minecraft-assets/package.json')), 'minecraft-assets', 'data')
const parse = (v: string) => v.split('.').map(Number)
const cmp = (a: string, b: string) => { const x = parse(a); const y = parse(b); for (let i = 0; i < 3; i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d } return 0 }
const VERSIONS = existsSync(DATA) ? readdirSync(DATA).filter(v => /^\d+\.\d+(\.\d+)?$/.test(v)).sort(cmp) : []

/** Texturas de la versión exacta o, si no hay, de la anterior más cercana. */
export const assetVersion = (version: string) => VERSIONS.findLast(v => cmp(v, version) <= 0) ?? VERSIONS[0]

const maps = new Map<string, Promise<Record<string, string>>>()
function textureMap (version: string, kind: 'items' | 'blocks') {
  const key = `${version}/${kind}`
  let m = maps.get(key)
  if (!m) maps.set(key, m = readFile(path.join(DATA, version, `${kind}_textures.json`), 'utf8').then(t => Object.fromEntries((JSON.parse(t) as { name: string; texture: string | null }[]).filter(e => e.texture).map(e => [e.name, e.texture!])), () => ({})))
  return m
}

/** Texturas que el juego dibuja con modelos especiales y no figuran en el índice. */
const TOP_FACES: Record<string, string> = { grass_block: 'grass_block_top', dirt_path: 'dirt_path_top', water: 'water_still', lava: 'lava_still', farmland: 'farmland', crafting_table: 'crafting_table_top', furnace: 'furnace_top', barrel: 'barrel_top' }

export async function findTexture (version: string, kind: 'item' | 'block' | 'entity', name: string): Promise<string | null> {
  const v = assetVersion(version)
  if (!v || !/^[a-z0-9_]{1,80}$/.test(name)) return null
  if (kind === 'entity') {
    // Cofres y camas no tienen textura de bloque: el juego los dibuja con un modelo propio.
    const [, folder, file] = /^(chest|bed)_(\w+)$/.exec(name) ?? []
    const f = folder && path.join(DATA, v, 'entity', folder, `${file}.png`)
    return f && existsSync(f) ? f : null
  }
  const candidates: string[] = []
  const indexed = async (k: 'items' | 'blocks') => {
    const t = (await textureMap(v, k))[name]?.replace(/^minecraft:/, '')
    if (t && !t.includes('missingno')) candidates.push(t.replace(/^block\//, 'blocks/').replace(/^item\//, 'items/'))
  }
  if (kind === 'block') { if (TOP_FACES[name]) candidates.push(`blocks/${TOP_FACES[name]}`); candidates.push(`blocks/${name}_top`, `blocks/${name}`); await indexed('blocks') }
  else candidates.push(`items/${name}`)
  await indexed('items')
  if (kind === 'item') candidates.push(`blocks/${name}`)
  for (const c of candidates) {
    if (!/^[a-z0-9_/]+$/.test(c)) continue
    const file = path.join(DATA, v, `${c}.png`)
    if (existsSync(file)) return file
  }
  return null
}

const SKINS = ['alex', 'ari', 'efe', 'kai', 'makena', 'noor', 'steve', 'sunny', 'zuri']
/** Skin por defecto que el juego asigna a un UUID (DefaultPlayerSkin). */
export function defaultSkin (uuid: string): string | null {
  const b = Buffer.from(uuid.replaceAll('-', ''), 'hex')
  const hash = b.readInt32BE(0) ^ b.readInt32BE(4) ^ b.readInt32BE(8) ^ b.readInt32BE(12)
  const i = ((hash % 18) + 18) % 18
  const v = VERSIONS.findLast(x => existsSync(path.join(DATA, x, 'entity', 'player', 'wide', 'steve.png')))
  return v ? path.join(DATA, v, 'entity', 'player', i < 9 ? 'slim' : 'wide', `${SKINS[i % 9]}.png`) : null
}
