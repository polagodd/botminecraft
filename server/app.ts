import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'
import { registerRoutes } from './api/routes.ts'
import { registerSecurity } from './api/security.ts'
import { BotManager } from './bots/BotManager.ts'
import { ROOT, type AppConfig } from './config.ts'
import { Database } from './db/database.ts'
import { SettingsRepository } from './db/repositories.ts'
import { Vault } from './security/vault.ts'
import { SystemMonitor } from './utils/systemMonitor.ts'
import { createGateway } from './ws/gateway.ts'

/** Arma la aplicación completa. Los tests la usan con su propia carpeta de datos. */
export async function createApp (config: AppConfig, onShutdownRequest: () => void = () => {}) {
  const vault = Vault.open(config.dataDir)
  const db = new Database(path.join(config.dataDir, 'manager.db'))
  const settings = new SettingsRepository(db)
  const manager = new BotManager(db, vault, settings)
  const monitor = new SystemMonitor(() => manager.all().filter(b => b.currentStatus === 'online').length)
  const app = Fastify({ bodyLimit: 512 * 1024 })
  const token = randomBytes(24).toString('hex')

  registerSecurity(app, config.allowLan)
  const gateway = createGateway(app.server, manager, settings, monitor, config.allowLan)
  registerRoutes(app, { manager, settings, monitor, dataDir: config.dataDir, notify: t => gateway.notify(t), shutdown: { token, run: onShutdownRequest } })

  const web = path.join(ROOT, 'dist', 'web')
  if (existsSync(web)) {
    await app.register(fastifyStatic, { root: web, setHeaders: (res, file) => { res.header('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache') } })
    // Las rutas del navegador (por ejemplo /bots/abc) las resuelve la interfaz.
    app.setNotFoundHandler((req, reply) => req.method === 'GET' && !req.url.startsWith('/api/') ? reply.sendFile('index.html') : reply.code(404).send({ error: 'No encontrado' }))
  }

  let closing: Promise<void> | null = null
  return {
    app, manager, settings, token,
    close: () => closing ??= (async () => {
      await manager.shutdown()
      monitor.close()
      await gateway.close()
      await app.close()
      db.close()
    })()
  }
}
