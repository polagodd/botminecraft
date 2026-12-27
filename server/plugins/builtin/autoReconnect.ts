import type { PluginFactory } from '../types.ts'

/** Retraso con crecimiento exponencial, acotado. `attempt` empieza en 1. */
export function backoffDelay (attempt: number, c: { initialDelayMs: number; multiplier: number; maxDelayMs: number }) {
  return Math.round(Math.min(c.maxDelayMs, c.initialDelayMs * c.multiplier ** (attempt - 1)))
}

export const autoReconnect: PluginFactory = ctx => ({
  onConnect () { ctx.status('running', 'Conexión vigilada') },
  onDisconnect (info) {
    if (info.kind === 'banned' || info.kind === 'permanent' || info.kind === 'auth') {
      ctx.log('warn', `No se reintenta: ${info.message}`)
      ctx.status('idle', 'Detenido por un error permanente')
      return
    }
    if (info.kind === 'kicked' && !ctx.config.onKick) {
      ctx.log('warn', 'No se reintenta: la reconexión después de un kick está desactivada')
      return
    }
    // Una conexión estable reinicia el contador; caídas inmediatas siguen sumando.
    const previous = info.onlineMs >= ctx.config.stableAfterMs ? 0 : ctx.host.attempt
    const next = previous + 1
    if (next > ctx.config.maxAttempts) {
      ctx.log('error', `Se alcanzó el máximo de ${ctx.config.maxAttempts} intentos`)
      ctx.host.giveUpReconnecting(`Sin conexión después de ${ctx.config.maxAttempts} intentos`)
      return
    }
    const delay = backoffDelay(next, ctx.config as any)
    ctx.log('info', `Reconexión ${next}/${ctx.config.maxAttempts} en ${(delay / 1000).toLocaleString('es-AR')} s`)
    ctx.status('waiting', `Intento ${next} de ${ctx.config.maxAttempts}`)
    ctx.host.scheduleReconnect(delay, next)
  }
})
