import type { PluginFactory } from '../types.ts'

/** El control llega por WebSocket; el plugin lo habilita y suelta las teclas si el navegador deja de dar señales. */
export const movement: PluginFactory = ctx => ({
  onJoin () { ctx.status('running', 'Listo para control manual') },
  onDisable () { ctx.host.stopMovement() }
})
