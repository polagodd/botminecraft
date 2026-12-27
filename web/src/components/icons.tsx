import { Armchair, Blocks, Bot, Drumstick, HeartPulse, KeyRound, ListOrdered, Move3d, Pickaxe, RefreshCw, Shield, Signpost, SlidersHorizontal, Sword, Tent, type LucideIcon, type LucideProps } from 'lucide-react'
import { useState } from 'react'
import { cn } from '../lib/utils.ts'

const ICONS: Record<string, LucideIcon> = { Armchair, Blocks, Bot, Drumstick, HeartPulse, KeyRound, ListOrdered, Move3d, Pickaxe, RefreshCw, Shield, Signpost, SlidersHorizontal, Sword, Tent }
export const PRESET_ICONS = ['Blocks', 'Bot', 'Shield', 'Sword', 'Pickaxe', 'Tent', 'Armchair', 'HeartPulse', 'Drumstick']
export const NamedIcon = ({ name, ...p }: { name: string } & LucideProps) => { const I = ICONS[name] ?? Blocks; return <I {...p} /> }

const CHESTS: Record<string, string> = { chest: 'normal', trapped_chest: 'trapped', ender_chest: 'ender' }
/** Textura real de la versión del bot. Si el juego usa un modelo 3D sin textura plana, muestra las iniciales. */
export function Texture ({ name, version = '1.21.5', kind = 'item', className, label }: { name: string; version?: string | null; kind?: 'item' | 'block'; className?: string; label?: string }) {
  const src = `/api/textures/${version ?? '1.21.5'}/${kind}/${name}.png`
  const [failed, setFailed] = useState('')
  const chest = CHESTS[name]; const bed = /^(\w+)_bed$/.exec(name)?.[1]
  const entity = chest ? `chest_${chest}` : bed ? `bed_${bed}` : null
  if (entity && failed !== entity) {
    const sheet = `/api/textures/${version ?? '1.21.5'}/entity/${entity}.png`
    const part = (x: number, y: number, w: number, h: number, tx: number, ty: number, flip = false) => (
      <svg x={tx} y={ty} width={w} height={h} viewBox={`${x} ${y} ${w} ${h}`} overflow='hidden'><image href={sheet} width='64' height='64' className='pixelated' transform={flip ? `translate(0 ${2 * y + h}) scale(1 -1)` : undefined} onError={() => setFailed(entity)} /></svg>
    )
    return <svg role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} viewBox={chest ? '0 0 16 16' : '0 0 32 32'} className={className}>{chest ? <>{part(42, 33, 14, 10, 1, 5, true)}{part(42, 14, 14, 5, 1, 1, true)}{part(1, 1, 2, 4, 7, 4, true)}</> : <>{part(6, 6, 16, 16, 8, 0)}{part(6, 28, 16, 16, 8, 16)}</>}</svg>
  }
  if (failed === src) return <span aria-label={label ?? name} className={cn('grid place-items-center bg-line-strong text-[10px] font-semibold text-ink uppercase', className)}>{name.split('_').map(w => w[0]).join('').slice(0, 3)}</span>
  // object-cover y object-top muestran solo el primer cuadro de las texturas animadas.
  return <img src={src} alt={label ?? ''} draggable={false} loading='lazy' onError={() => setFailed(src)} className={cn('pixelated object-cover object-top', className)} />
}
/** Cara de una cabeza de jugador, con su segunda capa. */
export function HeadTexture ({ hash, className, label }: { hash: string; className?: string; label?: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <Texture name='player_head' className={className} label={label} />
  const layer = (x: number) => <svg viewBox={`${x} 8 8 8`} x='0' y='0' width='8' height='8'><image href={`/api/heads/${hash}.png`} width='64' className='pixelated' onError={() => setFailed(true)} /></svg>
  return <svg role={label ? 'img' : undefined} aria-label={label} viewBox='0 0 8 8' className={className}>{layer(8)}{layer(40)}</svg>
}
export const SERVER_ICONS = ['grass_block', 'diamond', 'emerald', 'iron_sword', 'netherite_pickaxe', 'red_bed', 'tnt', 'ender_pearl', 'cake', 'redstone', 'compass', 'golden_apple', 'obsidian', 'nether_star']

const COLORS: Record<string, string> = { 0: '#7d7d86', 1: '#6f86ff', 2: '#3ecf5b', 3: '#35c4c4', 4: '#f2555a', 5: '#d86bdc', 6: '#ffb020', 7: '#c4c4cc', 8: '#8a8a94', 9: '#8593ff', a: '#6bf07a', b: '#6ff0f0', c: '#ff7b7f', d: '#ff8cff', e: '#ffff70', f: '#ffffff' }
/** Colores originales, para fondos claros como el de los menús del juego. */
const MENU_COLORS: Record<string, string> = { 0: '#000000', 1: '#0000aa', 2: '#00aa00', 3: '#00aaaa', 4: '#aa0000', 5: '#aa00aa', 6: '#ffaa00', 7: '#aaaaaa', 8: '#555555', 9: '#5555ff', a: '#55ff55', b: '#55ffff', c: '#ff5555', d: '#ff55ff', e: '#ffff55', f: '#ffffff' }
/** Interpreta códigos § de Minecraft. Aclara los colores que serían ilegibles sobre negro. */
export function MinecraftText ({ text, base, menu }: { text: string; base?: string; menu?: boolean }) {
  const colors = menu ? MENU_COLORS : COLORS
  const out: { t: string; c?: string; b?: boolean; i?: boolean; u?: boolean; s?: boolean }[] = []
  let st: Omit<(typeof out)[number], 't'> = {}
  for (const part of text.split(/(§#[0-9a-fA-F]{6}|§[0-9a-fk-orA-FK-OR])/)) {
    if (!part) continue
    if (part[0] !== '§') { out.push({ t: part, ...st }); continue }
    const k = part[1]!.toLowerCase()
    if (k === '#') st = { c: part.slice(1) }
    else if (colors[k]) st = { c: colors[k] }
    else if (k === 'l') st = { ...st, b: true }
    else if (k === 'o') st = { ...st, i: true }
    else if (k === 'n') st = { ...st, u: true }
    else if (k === 'm') st = { ...st, s: true }
    else if (k === 'r') st = {}
  }
  return <>{out.map((p, i) => <span key={i} style={{ color: p.c ?? base, fontWeight: p.b ? 600 : undefined, fontStyle: p.i ? 'italic' : undefined, textDecoration: p.u ? 'underline' : p.s ? 'line-through' : undefined }}>{p.t}</span>)}</>
}
