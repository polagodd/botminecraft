import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createApp } from './app.ts'
import { installStrayErrorHandlers } from './bots/strayErrors.ts'
import { loadConfig } from './config.ts'
import { logger } from './utils/logger.ts'

const config = loadConfig()
const runtimeFile = path.join(config.dataDir, 'runtime.json')
let ctx: Awaited<ReturnType<typeof createApp>> | null = null
let stopping = false

async function shutdown (reason: string, code = 0) {
  if (stopping) return
  stopping = true
  logger.info(`Cerrando (${reason})`)
  setTimeout(() => process.exit(code || 1), 8000).unref()
  try { await ctx?.close() } catch (e) { logger.error('Error al cerrar', e); code ||= 1 }
  rmSync(runtimeFile, { force: true })
  process.exit(code)
}

installStrayErrorHandlers(() => ctx?.manager)
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) process.on(s, () => void shutdown(s))

try {
  ctx = await createApp(config, () => void shutdown('pedido por STOP'))
  await ctx.app.listen({ host: config.host, port: config.port })
  writeFileSync(runtimeFile, JSON.stringify({ pid: process.pid, port: config.port, token: ctx.token, startedAt: Date.now() }), { mode: 0o600 })
  logger.info(`Minecraft Bot Manager en http://localhost:${config.port}`)
  ctx.manager.autoStart()
} catch (e: any) {
  logger.error(e?.code === 'EADDRINUSE' ? `El puerto ${config.port} está ocupado por otro programa. Cambiá PORT en el archivo .env.` : 'No se pudo iniciar', e)
  await shutdown('error de inicio', 1)
}
