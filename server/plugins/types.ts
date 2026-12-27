import type { Bot } from 'mineflayer'
import type { PostSpawnAction } from '../../shared/plugins.ts'
import type { BotError, DeathInfo, EventLevel, PluginState, SequenceProgress } from '../../shared/types.ts'

export interface DisconnectInfo extends BotError { wasOnline: boolean; onlineMs: number }

/** Lo que un plugin puede hacer con su bot. No expone la instancia ni a otros plugins. */
export interface PluginHost {
  readonly bot: Bot | null
  readonly attempt: number
  /** Envía chat o un comando. El registro oculta automáticamente las credenciales. */
  send (text: string): void
  /** Acciones de inventario en serie, para que dos plugins no muevan ítems a la vez. */
  exclusive<T> (fn: (bot: Bot) => Promise<T>): Promise<T>
  runAction (action: PostSpawnAction): Promise<string>
  stopMovement (): void
  scheduleReconnect (delayMs: number, attempt: number): void
  giveUpReconnecting (reason: string): void
  /** Ejecuta una secuencia guardada. Se rechaza si falla o si se detiene. */
  runSequence (id: string, options: { retries: number; retryDelayMs: number; onProgress: (p: SequenceProgress) => void }): Promise<void>
  stopSequence (): void
}

export interface PluginContext {
  readonly host: PluginHost
  /** Configuración vigente. Siempre leerla desde aquí: cambia en vivo. */
  readonly config: Record<string, any>
  log (level: EventLevel, message: string, data?: Record<string, unknown>): void
  status (state: Exclude<PluginState, 'disabled'>, detail?: string | null): void
  /** Escucha un evento del bot actual; se quita al desconectar o desactivar el plugin. */
  on (event: string, handler: (...args: any[]) => void): void
  /** Timers propios del plugin; se cancelan al desactivarlo o detener el bot. */
  setTimeout (fn: () => void | Promise<void>, ms: number): NodeJS.Timeout
  setInterval (fn: () => void | Promise<void>, ms: number): NodeJS.Timeout
  clearTimers (): void
  /** Espera cancelable. Se rechaza con PluginCancelled si el plugin se detiene o el bot se desconecta. */
  sleep (ms: number): Promise<void>
}

export class PluginCancelled extends Error { constructor () { super('Plugin detenido') } }

/** Todos los hooks son opcionales. Una excepción en cualquiera queda aislada en este plugin. */
export interface BotPlugin {
  /** Se activó el plugin (con o sin conexión). */
  onEnable? (): void
  /** Se desactivó o se detuvo el bot. Timers y listeners ya se limpian solos. */
  onDisable? (): void
  /** Hay una conexión nueva; el bot todavía no apareció. Registrar listeners aquí. */
  onConnect? (bot: Bot): void
  /** El bot apareció en el mundo por primera vez en esta conexión. */
  onJoin? (bot: Bot): void
  onDeath? (death: DeathInfo): void
  onRespawn? (death: DeathInfo): void
  onDisconnect? (info: DisconnectInfo): void
  onConfigChange? (): void
}

export type PluginFactory = (ctx: PluginContext) => BotPlugin
