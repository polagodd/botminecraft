import type { PostSpawnAction } from '../../../shared/plugins.ts'
import type { PluginFactory } from '../types.ts'

export const postSpawn: PluginFactory = ctx => {
  let running = false
  const run = async () => {
    const actions = ctx.config.actions as PostSpawnAction[]
    if (running || !actions.length) return
    running = true
    try {
      ctx.status('waiting', 'Esperando para empezar')
      await ctx.sleep(ctx.config.delayMs)
      for (const [i, action] of actions.entries()) {
        ctx.status('running', `Acción ${i + 1} de ${actions.length}`)
        if (action.type === 'wait') await ctx.sleep(action.seconds * 1000)
        else ctx.log('info', `${i + 1}/${actions.length}: ${await ctx.host.runAction(action)}`)
      }
      ctx.log('success', 'Secuencia completada')
      ctx.status('idle', 'Secuencia completada')
    } finally { running = false }
  }
  return {
    onJoin: () => run(),
    onRespawn: () => { if (ctx.config.afterRespawn) return run() }
  }
}
