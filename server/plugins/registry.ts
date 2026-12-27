import type { PluginFactory } from './types.ts'
import { autoEat } from './builtin/autoEat.ts'
import { autoReconnect } from './builtin/autoReconnect.ts'
import { autoRespawn } from './builtin/autoRespawn.ts'
import { movement } from './builtin/movement.ts'
import { postSpawn } from './builtin/postSpawn.ts'
import { serverLogin } from './builtin/serverLogin.ts'
import { serverSelector } from './builtin/serverSelector.ts'

/** La clave debe coincidir con el `id` declarado en shared/plugins.ts. */
export const PLUGIN_FACTORIES: Record<string, PluginFactory> = {
  'auto-respawn': autoRespawn,
  'auto-reconnect': autoReconnect,
  'server-login': serverLogin,
  'post-spawn': postSpawn,
  'server-selector': serverSelector,
  'auto-eat': autoEat,
  movement
}
