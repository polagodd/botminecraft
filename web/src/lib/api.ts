import { toast } from 'sonner'

export class ApiError extends Error {
  fields: Record<string, string>
  constructor (message: string, fields: Record<string, string> = {}) { super(message); this.fields = fields }
}

export async function api<T = void> (method: string, url: string, body?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch(url, { method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch { throw new ApiError('La aplicación no responde. Abrí START.bat y volvé a intentar.') }
  if (r.status === 204) return undefined as T
  const data = await r.json().catch(() => null)
  if (!r.ok) throw new ApiError(data?.error ?? `Error ${r.status}`, data?.fields)
  return data as T
}
export const get = <T>(url: string) => api<T>('GET', url)
export const post = <T = void>(url: string, body?: unknown) => api<T>('POST', url, body)

/** Ejecuta una acción mostrando el error como toast. Devuelve null si falló. */
export async function attempt<T> (fn: () => Promise<T>, success?: string): Promise<T | null> {
  try { const r = await fn(); if (success) toast.success(success); return r } catch (e) { toast.error(e instanceof Error ? e.message : String(e)); return null }
}
