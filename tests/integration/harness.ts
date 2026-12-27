import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../../server/app.ts'
import type { BotView } from '../../shared/types.ts'
import { freePort } from './mcServer.ts'

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
export async function until<T> (what: string, fn: () => T | Promise<T>, ms = 15_000): Promise<Exclude<T, false | null | undefined>> {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v as Exclude<T, false | null | undefined>
    if (Date.now() > end) throw new Error(`Se agotó la espera: ${what}`)
    await sleep(40)
  }
}

/** Levanta la aplicación real (HTTP, WebSocket y SQLite) sobre una carpeta temporal. */
export async function startApp (dataDir = mkdtempSync(path.join(os.tmpdir(), 'mbm-test-'))) {
  const port = await freePort()
  const ctx = await createApp({ host: '127.0.0.1', port, dataDir, allowLan: false })
  await ctx.app.listen({ host: '127.0.0.1', port })
  const url = `http://127.0.0.1:${port}`
  const api = async <T = any>(method: string, route: string, body?: unknown, expected = 200): Promise<T> => {
    const r = await fetch(url + route, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await r.text()
    if (r.status !== expected && !(expected === 200 && r.ok)) throw new Error(`${method} ${route} → ${r.status}: ${text}`)
    return (text && r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T
  }
  const bot = (id: string) => api<BotView>('GET', `/api/bots/${id}`)
  return {
    ...ctx, url, api, dataDir, bot,
    async create (username: string, mcPort: number, extra: object = {}) {
      return api<BotView>('POST', '/api/bots', { name: username, username, auth: 'offline', serverId: null, host: '127.0.0.1', port: mcPort, version: '1.21.5', group: null, autoStart: false, ...extra }, 201)
    },
    plugin: (id: string, plugin: string, enabled: boolean, config?: object) => api('PATCH', `/api/bots/${id}/plugins/${plugin}`, { enabled, config }),
    online: (id: string) => until(`bot ${id} online`, async () => { const b = await bot(id); if (b.live.status === 'error') throw new Error(b.live.error?.message); return b.live.status === 'online' && b.live.position && b }, 30_000),
    async events (id: string, category?: string) { return (await api('GET', `/api/bots/${id}/events?limit=500${category ? `&category=${category}` : ''}`)).events as { message: string; category: string; level: string; data: any }[] },
    action: (id: string, body: object) => api('POST', `/api/bots/${id}/action`, body),
    cleanup () { rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 }) }
  }
}
export type TestApp = Awaited<ReturnType<typeof startApp>>
