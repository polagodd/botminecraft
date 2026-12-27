import type { PluginFactory } from '../types.ts'

/** Al entrar al servidor reproduce la secuencia elegida para pasar de la lobby a una modalidad. */
export const serverSelector: PluginFactory = ctx => {
  // Activarlo con el bot ya conectado no debe moverlo: puede estar jugando en la modalidad.
  let late = false
  return {
    onEnable () { late = !!ctx.host.bot },
    async onJoin () {
      if (late) return ctx.status('idle', 'Se ejecuta en la próxima conexión')
      const id = ctx.config.sequenceId as string
      if (!id) return ctx.status('error', 'Elegí una secuencia')
      let failed: string | null = null
      try {
        await ctx.host.runSequence(id, {
          retries: ctx.config.retries, retryDelayMs: ctx.config.retryDelay * 1000,
          onProgress: p => { if (p.state === 'running') ctx.status('running', `Paso ${p.step} de ${p.total}: ${p.label}`); failed = p.error }
        })
        ctx.status('idle', 'Entró a la modalidad')
      } catch (e) {
        if (failed) ctx.status('error', failed)
        else if (ctx.host.bot) ctx.status('idle', (e as Error).message)
      }
    },
    onDisconnect () { late = false },
    onDisable () { ctx.host.stopSequence() }
  }
}
