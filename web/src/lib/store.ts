import { io } from 'socket.io-client'
import { create } from 'zustand'
import type { AppSettings, Bootstrap, BotView, Preset, ServerRecord, SystemInfo, SystemSample } from '../../../shared/types.ts'
import { API_REVISION } from '../../../shared/types.ts'
import { api, attempt, get as fetchJson } from './api.ts'

interface State {
  ready: boolean; outdated: boolean; connected: boolean; loadError: string | null
  bots: Record<string, BotView>; servers: ServerRecord[]; presets: Preset[]; settings: AppSettings; versions: string[]
  system: SystemInfo | null; samples: SystemSample[]
}
export const useStore = create<State>(() => ({
  ready: false, outdated: false, connected: false, loadError: null, bots: {}, servers: [], presets: [], versions: [], system: null, samples: [],
  settings: { maxConcurrentBots: 10, connectSpacingMs: 4000, viewDistance: 4, eventRetention: 5000, sidebarCollapsed: false, dashboardView: 'grid', reduceMotion: false }
}))
const { setState: set, getState } = useStore

export const socket = io({ autoConnect: false, transports: ['websocket'] })

async function load () {
  try {
    const [b, samples] = await Promise.all([fetchJson<Bootstrap>('/api/bootstrap'), fetchJson<SystemSample[]>('/api/system/history')])
    set({ ready: true, outdated: b.revision !== API_REVISION, loadError: null, bots: Object.fromEntries(b.bots.map(x => [x.id, x])), servers: b.servers, presets: b.presets, settings: b.settings, versions: b.versions, system: b.system, samples })
  } catch (e) { set({ loadError: (e as Error).message }) }
}

export function connect () {
  // Cada reconexión recarga todo: pudo haber cambios mientras no había enlace.
  socket.on('connect', () => { set({ connected: true }); void load() })
  socket.on('disconnect', () => set({ connected: false }))
  socket.on('connect_error', () => { if (!getState().ready) set({ loadError: 'No hay conexión con la aplicación. Se reintenta automáticamente.' }) })
  socket.on('bots', (list: BotView[]) => set(s => ({ bots: { ...s.bots, ...Object.fromEntries(list.map(b => [b.id, b])) } })))
  socket.on('bot:removed', (id: string) => set(s => { const bots = { ...s.bots }; delete bots[id]; return { bots } }))
  socket.on('servers', (servers: ServerRecord[]) => set({ servers }))
  socket.on('presets', (presets: Preset[]) => set({ presets }))
  socket.on('settings', (settings: AppSettings) => set({ settings }))
  socket.on('system', (sample: SystemSample) => set(s => ({ system: s.system && { ...s.system, sample }, samples: [...s.samples, sample].slice(-450) })))
  socket.connect()
}

export const upsertBot = (b: BotView) => set(s => ({ bots: { ...s.bots, [b.id]: b } }))
export async function saveSettings (patch: Partial<AppSettings>) {
  const before = getState().settings
  set({ settings: { ...before, ...patch } })
  if (!await attempt(() => api<AppSettings>('PATCH', '/api/settings', patch))) set({ settings: before })
}
export const useBotList = () => { const bots = useStore(s => s.bots); return Object.values(bots).sort((a, b) => a.createdAt - b.createdAt) }
