import type { PluginFactory } from '../types.ts'

const RETRY_MS = 1000
const SLOW_RETRY_MS = 5000

export const autoRespawn: PluginFactory = ctx => {
  let tries = 0
  let pending: NodeJS.Timeout | null = null
  const dead = () => { const b = ctx.host.bot; return !!b && b.health <= 0 }
  const cancel = () => { if (pending) clearTimeout(pending); pending = null }
  const later = (ms: number) => { cancel(); pending = ctx.setTimeout(attempt, ms) }
  const attempt = () => {
    pending = null
    if (!dead()) return ctx.status('running', 'Vigilando la vida del bot')
    tries++
    if (tries === ctx.config.retries + 2) {
      ctx.log('warn', `El servidor no respondió a ${tries - 1} pedidos de reaparición; se sigue intentando cada ${SLOW_RETRY_MS / 1000} s`)
      ctx.status('error', 'El servidor no responde a la reaparición; se sigue intentando')
    }
    ctx.host.bot!.respawn()
    later(tries > ctx.config.retries ? SLOW_RETRY_MS : RETRY_MS)
  }
  const schedule = () => {
    tries = 0
    ctx.status('waiting', `Reaparece en ${ctx.config.delayMs} ms`)
    later(ctx.config.delayMs)
  }
  const onConnect = () => {
    pending = null
    ctx.status('running', 'Vigilando la vida del bot')
    // Si muere apenas reaparece puede no haber aviso de la segunda muerte: comprobar siempre la vida real.
    ctx.setInterval(() => { if (!pending && dead()) schedule() }, 500)
    // Si se activa mientras el bot está muerto, actuar enseguida.
    if (dead()) schedule()
  }
  return {
    onConnect,
    onDeath: schedule,
    onRespawn () {
      if (dead()) return
      cancel()
      if (ctx.config.stayStill) ctx.host.stopMovement()
      ctx.status('running', 'Vigilando la vida del bot')
    },
    onConfigChange () { if (dead()) schedule() }
  }
}
