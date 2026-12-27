import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { BotEvent, BotView, EventCategory, InventoryView } from '../../../shared/types.ts'
import { get } from './api.ts'
import { socket, useStore } from './store.ts'

export function useNow (ms = 1000) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}
export function useDebounced<T> (value: T, ms = 250) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

/** Se suscribe a los datos detallados de un bot mientras la página está abierta. */
export function useWatchBot (id: string) {
  const connected = useStore(s => s.connected)
  useEffect(() => {
    if (!connected) return
    socket.emit('watch', id)
    return () => { socket.emit('unwatch', id) }
  }, [id, connected])
}

/** Inventario y menú abierto, actualizados en vivo mientras se mira al bot. */
export function useInventory (bot: BotView) {
  const online = bot.live.status === 'online'
  const { data, refetch } = useQuery({ queryKey: ['inventory', bot.id], queryFn: () => get<InventoryView>(`/api/bots/${bot.id}/inventory`) })
  const [live, setLive] = useState<InventoryView | null>(null)
  useEffect(() => {
    const on = (m: { botId: string; inventory: InventoryView }) => { if (m.botId === bot.id) setLive(m.inventory) }
    socket.on('inventory', on)
    return () => { socket.off('inventory', on) }
  }, [bot.id])
  useEffect(() => { setLive(null); void refetch() }, [online, refetch])
  return online ? live ?? data : undefined
}

const MAX = 2000
/** Historial paginado más eventos en vivo, con los mismos filtros aplicados a ambos. */
export function useEvents ({ botId, group, categories, search }: { botId?: string; /** Varios bots a la vez, con su chat y sus mensajes del servidor. */ group?: string[]; categories: EventCategory[] | null; search: string }) {
  const connected = useStore(s => s.connected)
  const [events, setEvents] = useState<BotEvent[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const key = categories?.join(',') ?? ''
  const ids = group?.join(',') ?? ''
  const version = useRef(0)
  const url = useCallback((before?: number) => {
    const p = new URLSearchParams({ limit: '200' })
    if (key) p.set('category', key)
    if (ids) p.set('bots', ids)
    if (search) p.set('search', search)
    if (before) p.set('before', String(before))
    return `${botId ? `/api/bots/${botId}/events` : '/api/events'}?${p}`
  }, [botId, ids, key, search])

  useEffect(() => {
    const v = ++version.current
    const allowed = key ? new Set(key.split(',')) : null
    const members = ids ? new Set(ids.split(',')) : null
    const term = search.toLowerCase()
    const matches = (e: BotEvent) => (!botId || e.botId === botId) && (!members || members.has(e.botId)) && (!allowed || allowed.has(e.category)) && (!term || e.message.toLowerCase().includes(term))
    const merge = (list: BotEvent[]) => setEvents(old => {
      const last = old.at(-1)?.id ?? 0
      const fresh = list.filter(e => e.id > last && matches(e))
      return fresh.length ? [...old, ...fresh].slice(-MAX) : old
    })
    const channel = botId ? 'events' : ids ? 'console' : 'activity'
    let early: BotEvent[] | null = []
    const onEvents = (list: BotEvent[]) => { if (early) early.push(...list); else merge(list) }
    socket.on(channel, onEvents)
    if (!botId) socket.emit(channel, true)
    setLoading(true)
    get<{ events: BotEvent[]; hasMore: boolean }>(url()).then(r => {
      if (v !== version.current) return
      setEvents(r.events); setHasMore(r.hasMore); setError(null); setLoading(false)
      const pending = early ?? []; early = null; merge(pending)
    }, e => { if (v === version.current) { setError(e.message); setLoading(false); early = null } })
    return () => { socket.off(channel, onEvents); if (!botId) socket.emit(channel, false) }
  }, [botId, ids, key, search, url, connected])

  const loadOlder = useCallback(async () => {
    const first = events[0]?.id
    if (!first || !hasMore) return
    const v = version.current
    const r = await get<{ events: BotEvent[]; hasMore: boolean }>(url(first))
    if (v === version.current) { setEvents(old => [...r.events, ...old]); setHasMore(r.hasMore) }
  }, [events, hasMore, url])
  return { events, hasMore, loading, error, loadOlder, clear: () => { setEvents([]); setHasMore(false) } }
}
