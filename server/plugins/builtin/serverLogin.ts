import { flattenReason } from '../../bots/disconnect.ts'
import type { PluginFactory } from '../types.ts'

type Kind = 'login' | 'register'
const REJECTED = /(contrase|password|clave).{0,40}(incorrect|wrong|invalid|inv[aá]lid|err[oó]ne)|(incorrect|wrong|invalid).{0,20}(password|contrase|clave)/i
/** Los servidores repiten el aviso cada pocos segundos. */
const REPEAT_MS = 10_000
const MAX_ATTEMPTS = 4

export const serverLogin: PluginFactory = ctx => {
  let busy = false
  let stopped = false
  let extrasSent = false
  let attempts = 0
  let last: Record<Kind, number> = { login: 0, register: 0 }
  const reset = () => { busy = false; stopped = false; attempts = 0; last = { login: 0, register: 0 } }
  const matches = (text: string, triggers: string[]) => triggers.some(t => text.includes(t.toLowerCase()))

  const giveUp = (message: string, status: string) => {
    stopped = true
    ctx.log('error', message)
    ctx.status('error', status)
  }

  const extras = async () => {
    if (extrasSent) return
    extrasSent = true
    for (const c of ctx.config.extraCommands as string[]) {
      await ctx.sleep(1500)
      ctx.host.send(c.replaceAll('{password}', ctx.config.password))
    }
  }

  const respond = async (kind: Kind) => {
    const now = Date.now()
    if (busy || stopped || now - last[kind] < REPEAT_MS) return
    if (!ctx.config.password) return giveUp('El servidor pide login, pero no hay una contraseña guardada', 'Falta la contraseña')
    if (now - Math.max(last.login, last.register) > 120_000) attempts = 0
    // Insistir con una contraseña que no sirve suele terminar en un baneo.
    if (++attempts > MAX_ATTEMPTS) return giveUp('El servidor sigue pidiendo login después de varios intentos. Revisá la contraseña.', 'El servidor no aceptó el login')
    busy = true
    ctx.status('waiting', kind === 'login' ? 'Enviando login' : 'Enviando registro')
    await ctx.sleep(ctx.config.delayMs)
    const template: string = kind === 'login' ? ctx.config.loginCommand : ctx.config.registerCommand
    ctx.host.send(template.replaceAll('{password}', ctx.config.password))
    last[kind] = Date.now()
    busy = false
    ctx.log('info', kind === 'login' ? 'Login enviado' : 'Registro enviado')
    ctx.status('running', kind === 'login' ? 'Login enviado' : 'Registro enviado')
    await extras()
  }

  const read = (text: string) => {
    if (!stopped && (last.login || last.register) && REJECTED.test(text)) return giveUp('El servidor rechazó la contraseña. Corregila en Configuration.', 'Contraseña rechazada')
    const t = `${text.toLowerCase()} `
    // «/register» primero: esos avisos suelen mencionar también /login.
    if (matches(t, ctx.config.registerTriggers)) return respond('register')
    if (matches(t, ctx.config.loginTriggers)) return respond('login')
  }

  return {
    onConnect () {
      reset(); extrasSent = false
      ctx.status('running', 'Esperando el aviso del servidor')
      // El chat de otros jugadores no puede disparar el envío de credenciales.
      ctx.on('messagestr', (text: string, position: string) => position === 'chat' ? undefined : read(text))
      ctx.on('title', (text: unknown) => read(flattenReason(text)))
    },
    onJoin () { if (ctx.config.withoutPrompt) return respond('login') },
    // Una contraseña corregida vuelve a probarse sin reconectar.
    onConfigChange: reset
  }
}
