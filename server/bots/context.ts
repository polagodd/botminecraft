import { AsyncLocalStorage } from 'node:async_hooks'
/** Identifica qué bot originó un error que escapó de Mineflayer, para aislarlo del resto. */
export const botContext = new AsyncLocalStorage<{ botId: string }>()
