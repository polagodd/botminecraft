/** Proceso aparte: Vitest intercepta las excepciones globales, así que el aislamiento se prueba fuera de él. */
import { installStrayErrorHandlers } from '../../server/bots/strayErrors.ts'
import { startApp, until } from './harness.ts'

const app = await startApp()
installStrayErrorHandlers(() => app.manager)
await app.api('PATCH', '/api/settings', { connectSpacingMs: 0 })
const [victim, other] = [await app.create('Victima', Number(process.argv[2])), await app.create('Testigo', Number(process.argv[2]))]
for (const b of [victim, other]) await app.api('POST', `/api/bots/${b.id}/start`)
await Promise.all([app.online(victim.id), app.online(other.id)])
// El motor de física lee el inventario en su propio timer: la excepción escapa de todos los try/catch.
Object.defineProperty(app.manager.get(victim.id).bot!, 'inventory', { get () { throw new Error('fallo inducido') } })
await until('víctima detenida', async () => (await app.bot(victim.id)).live.status === 'offline', 10_000)
const result = { victim: (await app.bot(victim.id)).live.status, other: (await app.bot(other.id)).live.status, logged: (await app.events(victim.id, 'error')).some(e => e.message.includes('fallo inducido')) }
await app.close()
app.cleanup()
console.log(JSON.stringify(result))
process.exit(0)
