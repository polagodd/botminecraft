import { createContext, useContext, useMemo } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import type { BotAction } from '../../../shared/schemas.ts'
import type { Step } from '../../../shared/sequences.ts'
import type { ActionResult, BotView, ControlKey, GroupResult } from '../../../shared/types.ts'
import { api, attempt, post } from './api.ts'
import { socket, useStore } from './store.ts'

/** Dentro del control general, las mismas pantallas de un bot mandan sus acciones a todos los elegidos. */
export interface Group { ids: string[]; report: (r: GroupResult[]) => void }
export const GroupContext = createContext<Group | null>(null)

const KEY = 'mbm:group:excluded'
const read = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] } }
/** Se guardan los que quedan afuera: un bot nuevo entra solo al grupo. */
export const useExcluded = create<{ excluded: string[] }>(() => ({ excluded: read() }))
export const setExcluded = (excluded: string[]) => {
  useExcluded.setState({ excluded })
  try { localStorage.setItem(KEY, JSON.stringify(excluded)) } catch { /* sin almacenamiento */ }
}

const NOTIFY = { accepted: toast.success, rejected: toast.error, unconfirmed: toast.warning }
type Socketed = { ok: boolean; error?: string }

export function summarize (r: GroupResult[], leader?: string): ActionResult {
  const { bots } = useStore.getState()
  const bad = r.filter(x => x.outcome === 'rejected')
  if (bad.length) {
    const first = `${bots[bad[0]!.id]?.name ?? 'Un bot'}: ${bad[0]!.message}`
    return { outcome: bad.length === r.length ? 'rejected' : 'unconfirmed', message: r.length === 1 ? first : `Falló en ${bad.length} de ${r.length} bots. ${first}` }
  }
  const main = r.find(x => x.id === leader) ?? r[0]
  return { outcome: r.every(x => x.outcome === 'accepted') ? 'accepted' : 'unconfirmed', message: `${r.length} ${r.length === 1 ? 'bot' : 'bots'}. ${main?.message ?? ''}` }
}

export function useTarget (bot: BotView) {
  const group = useContext(GroupContext)
  const id = bot.id
  return useMemo(() => {
    /** Los fallos siempre se avisan. Si sale bien se muestra `message`, el resultado, o nada con `quiet`. */
    const send = async (method: string, url: string, body: object, { message, quiet }: { message?: string; quiet?: boolean } = {}): Promise<ActionResult | null> => {
      const r = await attempt(() => api<GroupResult[]>(method, url, { ids: group!.ids, ...body }))
      if (!r) return null
      group!.report(r)
      const s = summarize(r, id)
      if (r.some(x => x.outcome === 'rejected')) NOTIFY[s.outcome](s.message)
      else if (message) toast.success(message)
      else if (!quiet) NOTIFY[s.outcome](s.message)
      return s
    }
    const live = (alive: boolean) => group!.ids.filter(i => { const l = useStore.getState().bots[i]?.live; return l?.status === 'online' && (!alive || l.alive) })
    return {
      group,
      /** `quiet`: solo avisa si algo falló, para acciones cuyo efecto ya se ve en pantalla. */
      act: async (action: BotAction, quiet = false): Promise<ActionResult | null> => {
        if (group) return send('POST', '/api/group/action', { leader: id, action }, { quiet })
        const r = await attempt(() => post<ActionResult>(`/api/bots/${id}/action`, action))
        if (r && (!quiet || r.outcome === 'rejected')) NOTIFY[r.outcome](r.message)
        return r
      },
      patchPlugin: async (plugin: string, patch: { enabled?: boolean; config?: object }, message?: string) => group
        ? await send('PATCH', `/api/group/plugins/${plugin}`, { patch }, { message, quiet: true }) !== null
        : await attempt(() => api('PATCH', `/api/bots/${id}/plugins/${plugin}`, patch), message) !== null,
      applyPreset: async (presetId: string, message: string) => group
        ? await send('POST', '/api/group/preset', { presetId }, { message }) !== null
        : await attempt(() => post(`/api/bots/${id}/preset`, { presetId }), message) !== null,
      play: async (run: { sequenceId: string } | { name: string; steps: Step[] }) => {
        if (group) await send('POST', '/api/group/sequence', { ids: live(false), run }, { quiet: true }); else await attempt(() => post(`/api/bots/${id}/sequence`, run))
      },
      stopSequence: async () => { if (group) await send('POST', '/api/group/sequence/stop', {}, { quiet: true }); else await attempt(() => api('DELETE', `/api/bots/${id}/sequence`)) },
      control: (key: ControlKey, state: boolean, failed: () => void) => {
        if (!group) return socket.emit('control', { botId: id, key, state }, (r: Socketed) => { if (!r.ok) { failed(); toast.error(r.error) } })
        for (const botId of live(state)) socket.emit('control', { botId, key, state }, (r: Socketed) => { if (!r.ok) toast.error(r.error, { id: 'control' }) })
      },
      keep: () => { for (const i of group ? live(false) : [id]) socket.emit('control:keep', i) },
      look: (dyaw: number, dpitch: number) => { for (const botId of group ? live(true) : [id]) socket.emit('look', { botId, dyaw, dpitch }, (r: Socketed) => { if (!r.ok) toast.error(r.error, { id: 'control' }) }) }
    }
  }, [group, id])
}
