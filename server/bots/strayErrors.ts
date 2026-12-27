import { logger } from '../utils/logger.ts'
import type { BotManager } from './BotManager.ts'
import { botContext } from './context.ts'

/** Un error que escapa de una librería se atribuye al bot que lo causó y detiene solo a ese bot. */
export function installStrayErrorHandlers (manager: () => BotManager | undefined) {
  const stray = (kind: string) => (e: unknown) => {
    if (manager()?.handleStrayError(botContext.getStore()?.botId, e)) return
    logger.error(`${kind} sin bot asociado`, e)
  }
  process.on('uncaughtException', stray('Excepción'))
  process.on('unhandledRejection', stray('Promesa rechazada'))
}
