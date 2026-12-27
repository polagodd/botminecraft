import type { FastifyInstance } from 'fastify'

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Bloquea DNS rebinding y pedidos de otras páginas abiertas en el mismo navegador. */
export function isTrustedRequest (headers: { host?: string; origin?: string }, allowLan: boolean): boolean {
  const hostname = (value: string) => { try { return new URL(`http://${value}`).hostname } catch { return '' } }
  if (!headers.host) return false
  if (!allowLan && !LOCAL.has(hostname(headers.host))) return false
  if (headers.origin === undefined) return true
  try { return new URL(headers.origin).host === headers.host } catch { return false }
}

export function registerSecurity (app: FastifyInstance, allowLan: boolean) {
  app.addHook('onRequest', async (req, reply) => {
    // Las lecturas también se controlan: exponen logs y coordenadas.
    if (!isTrustedRequest(req.headers, allowLan)) return reply.code(403).send({ error: 'Origen no permitido' })
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('X-Frame-Options', 'DENY')
    reply.header('Referrer-Policy', 'no-referrer')
    reply.header('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  })
}
