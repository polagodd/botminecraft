import { z } from 'zod'
import type { PluginConfigEntry, PluginConfigMap } from './types.ts'

/** Valor que la API devuelve en lugar de un secreto guardado. */
export const SECRET_MASK = '__SECRET_SET__'

interface FieldBase { key: string; label: string; help?: string }
export type PluginField =
  | (FieldBase & { type: 'number'; default: number; min: number; max: number; step?: number; unit?: string })
  | (FieldBase & { type: 'boolean'; default: boolean })
  | (FieldBase & { type: 'text'; default: string; maxLength?: number; placeholder?: string })
  | (FieldBase & { type: 'secret'; default: string })
  | (FieldBase & { type: 'select'; default: string; options: { value: string; label: string }[] })
  | (FieldBase & { type: 'list'; default: string[]; placeholder?: string })
  | (FieldBase & { type: 'actions'; default: PostSpawnAction[] })
  /** ID de una secuencia guardada, o vacío. */
  | (FieldBase & { type: 'sequence'; default: string })

export interface PluginDefinition {
  id: string
  name: string
  description: string
  /** Nombre del icono de Lucide. */
  icon: string
  fields: PluginField[]
}

const line = (max: number) => z.string().max(max).refine(s => !/[\r\n\0]/.test(s), 'No puede contener saltos de línea')
const coord = z.number().finite().min(-30_000_000).max(30_000_000)

export const postSpawnActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('command'), text: line(256).min(1, 'Escribí un comando') }),
  z.object({ type: z.literal('wait'), seconds: z.number().min(0.1).max(3600) }),
  z.object({ type: z.literal('slot'), slot: z.number().int().min(0).max(8) }),
  z.object({ type: z.literal('look'), yaw: z.number().min(-180).max(180), pitch: z.number().min(-90).max(90) }),
  z.object({ type: z.literal('interact'), x: coord, y: coord, z: coord }),
  z.object({ type: z.literal('use') }),
  z.object({ type: z.literal('still') })
])
export type PostSpawnAction = z.infer<typeof postSpawnActionSchema>

export const PLUGIN_DEFINITIONS: PluginDefinition[] = [
  {
    id: 'auto-respawn',
    name: 'Auto Respawn',
    description: 'Detecta la muerte del bot y lo hace reaparecer en su cama o en el spawn del mundo.',
    icon: 'HeartPulse',
    fields: [
      { key: 'delayMs', label: 'Retraso antes de reaparecer', type: 'number', default: 1000, min: 0, max: 600_000, step: 100, unit: 'ms' },
      { key: 'stayStill', label: 'Quedarse quieto después de reaparecer', type: 'boolean', default: true, help: 'Suelta todas las teclas de movimiento al volver.' },
      { key: 'retries', label: 'Reintentos rápidos', type: 'number', default: 5, min: 0, max: 50, help: 'Uno por segundo si el servidor no responde. Después sigue probando cada 5 segundos.' }
    ]
  },
  {
    id: 'auto-reconnect',
    name: 'Auto Reconnect',
    description: 'Vuelve a conectar tras cortes transitorios. Se detiene ante baneos y errores permanentes.',
    icon: 'RefreshCw',
    fields: [
      { key: 'initialDelayMs', label: 'Primer retraso', type: 'number', default: 5000, min: 1000, max: 3_600_000, step: 500, unit: 'ms' },
      { key: 'multiplier', label: 'Multiplicador de backoff', type: 'number', default: 2, min: 1, max: 10, step: 0.1 },
      { key: 'maxDelayMs', label: 'Retraso máximo', type: 'number', default: 300_000, min: 1000, max: 86_400_000, step: 1000, unit: 'ms' },
      { key: 'maxAttempts', label: 'Intentos máximos', type: 'number', default: 10, min: 1, max: 1000 },
      { key: 'onKick', label: 'Reconectar después de un kick', type: 'boolean', default: true, help: 'Los baneos, la whitelist y los inicios de sesión duplicados nunca se reintentan.' },
      { key: 'stableAfterMs', label: 'Reiniciar el contador tras estar conectado', type: 'number', default: 60_000, min: 5000, max: 3_600_000, step: 1000, unit: 'ms' }
    ]
  },
  {
    id: 'server-login',
    name: 'Server Login',
    description: 'Inicia sesión en servidores que piden /login o /register por chat.',
    icon: 'KeyRound',
    fields: [
      { key: 'password', label: 'Contraseña del servidor', type: 'secret', default: '', help: 'Se guarda cifrada y nunca aparece en los logs.' },
      { key: 'loginCommand', label: 'Comando de login', type: 'text', default: '/login {password}', maxLength: 200 },
      { key: 'registerCommand', label: 'Comando de registro', type: 'text', default: '/register {password} {password}', maxLength: 200 },
      { key: 'loginTriggers', label: 'Textos que piden login', type: 'list', default: ['/login', '/l '], placeholder: '/login' },
      { key: 'registerTriggers', label: 'Textos que piden registro', type: 'list', default: ['/register', '/reg '], placeholder: '/register' },
      { key: 'delayMs', label: 'Retraso antes de responder', type: 'number', default: 1000, min: 0, max: 60_000, step: 100, unit: 'ms' },
      { key: 'withoutPrompt', label: 'Enviar el login aunque el servidor no lo pida', type: 'boolean', default: false },
      { key: 'extraCommands', label: 'Comandos posteriores al login', type: 'list', default: [], placeholder: '/server survival' }
    ]
  },
  {
    id: 'post-spawn',
    name: 'Post Spawn Actions',
    description: 'Ejecuta una secuencia de acciones al entrar al servidor.',
    icon: 'ListOrdered',
    fields: [
      { key: 'delayMs', label: 'Retraso inicial', type: 'number', default: 2000, min: 0, max: 600_000, step: 100, unit: 'ms' },
      { key: 'afterRespawn', label: 'Repetir después de cada reaparición', type: 'boolean', default: false },
      { key: 'actions', label: 'Secuencia', type: 'actions', default: [] }
    ]
  },
  {
    id: 'server-selector',
    name: 'Server Selector',
    description: 'Al conectarse, entra solo a una modalidad desde la lobby siguiendo una secuencia grabada o armada por vos.',
    icon: 'Signpost',
    fields: [
      { key: 'sequenceId', label: 'Secuencia al conectar', type: 'sequence', default: '', help: 'Se crean y editan en la pestaña Server Selector del bot.' },
      { key: 'retries', label: 'Reintentos si algo falla', type: 'number', default: 2, min: 0, max: 20 },
      { key: 'retryDelay', label: 'Espera entre reintentos', type: 'number', default: 5, min: 1, max: 600, unit: 's' }
    ]
  },
  {
    id: 'auto-eat',
    name: 'Auto Eat',
    description: 'Come cuando baja el hambre, usando la mejor comida disponible.',
    icon: 'Drumstick',
    fields: [
      { key: 'threshold', label: 'Comer cuando el hambre sea menor o igual a', type: 'number', default: 14, min: 1, max: 19 },
      { key: 'priority', label: 'Prioridad', type: 'select', default: 'saturation', options: [
        { value: 'saturation', label: 'Más saturación' },
        { value: 'foodPoints', label: 'Más puntos de hambre' }
      ] },
      { key: 'banned', label: 'Comidas excluidas', type: 'list', default: ['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'chicken', 'suspicious_stew', 'chorus_fruit'], placeholder: 'golden_apple' },
      { key: 'restoreSlot', label: 'Volver al slot anterior al terminar', type: 'boolean', default: true }
    ]
  },
  {
    id: 'movement',
    name: 'Movement',
    description: 'Habilita el control manual desde el navegador con botones y WASD.',
    icon: 'Move3d',
    fields: [
      { key: 'lookStep', label: 'Giro por pulsación', type: 'number', default: 15, min: 1, max: 90, unit: '°' },
      { key: 'maxHoldMs', label: 'Soltar teclas sin señal del navegador', type: 'number', default: 15_000, min: 1000, max: 600_000, step: 500, unit: 'ms', help: 'Evita que el bot siga caminando si se cierra la pestaña.' }
    ]
  }
]

export const PLUGIN_IDS = PLUGIN_DEFINITIONS.map(p => p.id)
const byId = new Map(PLUGIN_DEFINITIONS.map(p => [p.id, p]))
export const getPluginDefinition = (id: string) => byId.get(id)

function fieldSchema (f: PluginField): z.ZodType {
  switch (f.type) {
    case 'number': return z.number().min(f.min, `Mínimo ${f.min}`).max(f.max, `Máximo ${f.max}`)
    case 'boolean': return z.boolean()
    case 'text': return line(f.maxLength ?? 256)
    case 'sequence': return line(64)
    case 'secret': return line(128)
    case 'select': return z.enum(f.options.map(o => o.value) as [string, ...string[]])
    case 'list': return z.array(line(256).min(1)).max(100)
    case 'actions': return z.array(postSpawnActionSchema).max(100)
  }
}

export function pluginConfigSchema (def: PluginDefinition) {
  return z.strictObject(Object.fromEntries(def.fields.map(f => [f.key, fieldSchema(f)])))
}

export function defaultPluginConfig (def: PluginDefinition): Record<string, unknown> {
  return Object.fromEntries(def.fields.map(f => [f.key, structuredClone(f.default)]))
}

/** Completa campos faltantes y descarta desconocidos o inválidos, para configuraciones de versiones anteriores. */
export function normalizePluginConfig (def: PluginDefinition, raw: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of def.fields) {
    const parsed = fieldSchema(f).safeParse(raw[f.key])
    out[f.key] = parsed.success ? parsed.data : structuredClone(f.default)
  }
  return out
}

export function normalizePluginMap (raw: Partial<Record<string, Partial<PluginConfigEntry>>> = {}): PluginConfigMap {
  return Object.fromEntries(PLUGIN_DEFINITIONS.map(def => [def.id, {
    enabled: raw[def.id]?.enabled ?? false,
    config: normalizePluginConfig(def, raw[def.id]?.config)
  }]))
}

export function stripSecrets (map: PluginConfigMap): PluginConfigMap {
  const copy = structuredClone(map)
  for (const def of PLUGIN_DEFINITIONS) {
    for (const f of def.fields) if (f.type === 'secret' && copy[def.id]) copy[def.id]!.config[f.key] = ''
  }
  return copy
}
