import { z } from 'zod'
import { PLUGIN_DEFINITIONS, PLUGIN_IDS, normalizePluginMap, pluginConfigSchema } from './plugins.ts'
import { runSequenceSchema } from './sequences.ts'
import { CONTROL_KEYS, EVENT_CATEGORIES } from './types.ts'

export const hostSchema = z.string().trim().min(1, 'Ingresá la dirección del servidor').max(253)
  .regex(/^(?:[a-zA-Z0-9_](?:[a-zA-Z0-9_-]*[a-zA-Z0-9_])?\.)*[a-zA-Z0-9_](?:[a-zA-Z0-9_-]*[a-zA-Z0-9_])?$|^[0-9a-fA-F:]+$/, 'Dirección inválida: usá un dominio o una IP, sin puerto')
export const portSchema = z.number({ error: 'Ingresá un puerto' }).int().min(1, 'Entre 1 y 65535').max(65535, 'Entre 1 y 65535')
export const versionSchema = z.string().regex(/^(auto|\d+\.\d+(\.\d+)?)$/, 'Versión inválida')
const name = z.string().trim().min(1, 'Ingresá un nombre').max(48, 'Máximo 48 caracteres')
const group = z.string().trim().max(32, 'Máximo 32 caracteres').nullable().transform(v => v || null)
const authSchema = z.enum(['offline', 'microsoft'])
const id = z.string().min(1).max(64)

/** Login que piden los servidores por chat. `password` admite SECRET_MASK para conservar la guardada. */
export const serverLoginSchema = z.object({
  enabled: z.boolean(),
  password: z.string().max(128, 'Máximo 128 caracteres').regex(/^\S*$/, 'No puede tener espacios')
}).refine(v => !v.enabled || v.password !== '', { path: ['password'], message: 'Escribí la contraseña' })

const botFields = z.object({
  name,
  username: z.string().trim().min(1, 'Ingresá un nombre de usuario').max(64),
  auth: authSchema,
  serverId: id.nullable(),
  host: hostSchema,
  port: portSchema,
  version: versionSchema,
  group,
  autoStart: z.boolean(),
  serverLogin: serverLoginSchema.optional()
})
const offlineName = (v: { auth?: string; username?: string }, ctx: z.RefinementCtx) => {
  if (v.auth === 'offline' && v.username !== undefined && !/^\w{3,16}$/.test(v.username)) {
    ctx.addIssue({ code: 'custom', path: ['username'], message: 'De 3 a 16 letras, números o guiones bajos' })
  }
}
export const botInputSchema = botFields.superRefine(offlineName)
export type BotInput = z.infer<typeof botInputSchema>
export const botCreateSchema = botFields.extend({ presetId: id.nullable().default(null) }).superRefine(offlineName)

export const serverInputSchema = z.object({
  name, host: hostSchema, port: portSchema, version: versionSchema, auth: authSchema,
  icon: z.string().regex(/^[a-z0-9_]{1,64}$/),
  defaults: z.object({ presetId: id.nullable(), group, autoStart: z.boolean() })
})
export type ServerInput = z.infer<typeof serverInputSchema>

export const pluginPatchSchema = z.object({ enabled: z.boolean().optional(), config: z.record(z.string(), z.unknown()).optional() })

export const pluginMapSchema = z.record(z.enum(PLUGIN_IDS as [string, ...string[]]), z.object({ enabled: z.boolean(), config: z.record(z.string(), z.unknown()) }))
  // Con claves enum, Zod exige todas; las faltantes se completan antes con prefault.
  .superRefine((map, ctx) => {
    for (const def of PLUGIN_DEFINITIONS) {
      const r = pluginConfigSchema(def).safeParse(map[def.id]?.config)
      if (!r.success) for (const i of r.error.issues) ctx.addIssue({ code: 'custom', path: [def.id, 'config', ...i.path], message: i.message })
    }
  })

export const presetInputSchema = z.object({
  name,
  description: z.string().trim().max(200).default(''),
  icon: z.string().regex(/^[A-Za-z0-9]{1,40}$/).default('Blocks'),
  plugins: z.preprocess(v => {
    // Rellena plugins ausentes sin ocultar configuraciones inválidas de los presentes.
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v
    const base = normalizePluginMap()
    const out: Record<string, unknown> = { ...base }
    for (const [k, e] of Object.entries(v as Record<string, any>)) out[k] = { enabled: e?.enabled ?? false, config: { ...base[k]?.config, ...e?.config } }
    return out
  }, pluginMapSchema)
})
export const presetImportSchema = z.object({ format: z.literal('mbm-preset'), version: z.literal(1), preset: presetInputSchema })

export const settingsSchema = z.object({
  maxConcurrentBots: z.number().int().min(1).max(200),
  connectSpacingMs: z.number().int().min(0).max(60_000),
  viewDistance: z.number().int().min(2).max(12),
  eventRetention: z.number().int().min(500).max(100_000),
  sidebarCollapsed: z.boolean(),
  dashboardView: z.enum(['grid', 'list']),
  reduceMotion: z.boolean()
})
export const settingsPatchSchema = settingsSchema.partial()

const coordInt = z.number().int().min(-30_000_000).max(30_000_000)
const slot = z.number().int().min(0).max(200)
const coordReal = z.number().min(-30_000_000).max(30_000_000)
const entityId = z.number().int()
const walkTimeout = z.number().min(1).max(600).default(60)
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('chat'), text: z.string().trim().min(1).max(256).refine(s => !/[\r\n\0]/.test(s), 'Una sola línea') }),
  z.object({ type: z.literal('respawn') }),
  z.object({ type: z.literal('look'), yaw: z.number().min(-360).max(360), pitch: z.number().min(-90).max(90) }),
  z.object({ type: z.literal('stopMovement') }),
  z.object({ type: z.literal('interactBlock'), x: coordInt, y: coordInt, z: coordInt }),
  z.object({ type: z.literal('useItem') }),
  z.object({ type: z.literal('wake') }),
  z.object({ type: z.literal('selectHotbar'), slot: z.number().int().min(0).max(8) }),
  z.object({ type: z.literal('moveItem'), from: slot, to: slot }),
  z.object({ type: z.literal('equipItem'), slot, destination: z.enum(['hand', 'head', 'torso', 'legs', 'feet', 'off-hand']) }),
  z.object({ type: z.literal('dropItem'), slot, all: z.boolean() }),
  z.object({ type: z.literal('closeWindow') }),
  z.object({ type: z.literal('clickWindow'), slot, button: z.enum(['left', 'right']) }),
  z.object({ type: z.literal('useHotbar'), slot: z.number().int().min(0).max(8) }),
  z.object({ type: z.literal('lookAtEntity'), id: entityId }),
  z.object({ type: z.literal('interactEntity'), id: entityId }),
  z.object({ type: z.literal('walkToEntity'), id: entityId, distance: z.number().min(1).max(16).default(2), timeout: walkTimeout }),
  z.object({ type: z.literal('walkTo'), x: coordReal, y: coordReal, z: coordReal, timeout: walkTimeout })
])
export type BotAction = z.infer<typeof actionSchema>

export const bulkSchema = z.object({ ids: z.union([z.literal('all'), z.array(id).min(1).max(500)]), action: z.enum(['start', 'stop', 'restart', 'delete']) })
const targets = z.union([z.literal('all'), z.array(id).min(1, 'Elegí al menos un bot').max(500)])
/** Mover, equipar o soltar ítems queda afuera: cada bot tiene su inventario en otro orden. */
export const groupActionSchema = z.object({
  ids: targets,
  /** Bot que se está mirando: de su menú o de sus NPC sale lo que repiten los demás. */
  leader: id,
  action: actionSchema.refine(a => !['moveItem', 'equipItem', 'dropItem'].includes(a.type), 'Esa acción solo se puede hacer bot por bot')
})
export const groupSequenceSchema = z.object({ ids: targets, run: runSequenceSchema })
export const groupTargetsSchema = z.object({ ids: targets })
export const groupPluginSchema = z.object({ ids: targets, patch: pluginPatchSchema })
export const groupPresetSchema = z.object({ ids: targets, presetId: id })
export const pingSchema = z.object({ host: hostSchema, port: portSchema, version: versionSchema })
export const controlSchema = z.object({ botId: id, key: z.enum(CONTROL_KEYS as unknown as [string, ...string[]]), state: z.boolean() })
export const lookSchema = z.object({ botId: id, dyaw: z.number().min(-180).max(180), dpitch: z.number().min(-90).max(90) })
export const eventsQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  category: z.string().optional().transform(v => v ? v.split(',').filter(c => (EVENT_CATEGORIES as readonly string[]).includes(c)) : undefined),
  search: z.string().max(200).optional(),
  botId: id.optional(),
  bots: z.string().max(40_000).optional().transform(v => v ? v.split(',').slice(0, 500) : undefined)
})
export const recordingSchema = z.object({ op: z.enum(['start', 'stop', 'discard']) })
