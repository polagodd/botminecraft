import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
export const cn = (...v: ClassValue[]) => twMerge(clsx(v))

const nf = new Intl.NumberFormat('es-AR')
export const num = (n: number | null | undefined, digits = 0) => n == null ? '—' : digits ? n.toLocaleString('es-AR', { maximumFractionDigits: digits }) : nf.format(Math.round(n))
export const bytes = (n: number) => n >= 1024 ** 3 ? `${num(n / 1024 ** 3, 2)} GB` : `${num(n / 1024 ** 2)} MB`
export function duration (ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)); const d = Math.floor(s / 86400); const h = Math.floor(s / 3600) % 24; const m = Math.floor(s / 60) % 60
  if (d) return `${d} d ${h} h`
  if (h) return `${h} h ${m} min`
  if (m) return `${m} min ${s % 60} s`
  return `${s} s`
}
export const distance = (m: number) => m >= 1000 ? `${num(m / 1000, 1)} km` : `${num(m)} m`
export const clock = (ts: number) => new Date(ts).toLocaleTimeString('es-AR', { hour12: false })
export const dateTime = (ts: number | null) => ts ? new Date(ts).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false }) : 'Nunca'
export const coords = (p: { x: number; y: number; z: number } | null | undefined) => p ? `${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}` : '—'
export const dimension = (d: string | null) => {
  if (!d) return '—'
  const k = d.replace('minecraft:', '')
  return ({ overworld: 'Overworld', the_nether: 'Nether', nether: 'Nether', the_end: 'End', end: 'End' } as Record<string, string>)[k] ?? k
}
