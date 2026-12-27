import { z } from 'zod'
import type { Vec } from './types.ts'

/** Pasos que un bot puede repetir solo. Los comparten el motor, el grabador y el editor visual. */

/** Las contraseñas viven cifradas en Server Login; una secuencia se guarda en texto legible. */
export const AUTH_COMMAND = /^\s*\/(?:[\w-]+:)?(?:login|l|log|register|reg|changepassword|changepw|unregister|2fa|totp)\s+\S/i
/** «/l» y «/log» también son comandos comunes sin contraseña: solo se rechazan los inequívocos. */
const PASSWORD_COMMAND = /^\s*\/(?:[\w-]+:)?(?:login|register|reg|changepassword|changepw|unregister)\s+\S/i

const text = (max: number) => z.string().max(max, `Máximo ${max} caracteres`).refine(s => !/[\r\n\0]/.test(s), 'Una sola línea')
const seconds = (min: number, max: number) => z.number({ error: 'Completá los segundos' }).min(min, `Mínimo ${min} s`).max(max, `Máximo ${max} s`)
const coord = z.number({ error: 'Completá la coordenada' }).min(-30_000_000).max(30_000_000)
const vec = z.object({ x: coord, y: coord, z: coord })
const timeout = seconds(1, 600)
const button = z.enum(['left', 'right'])

export const stepSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('waitLobby'), seconds: seconds(0, 600) }),
  z.object({
    type: z.literal('find'), name: text(100), entityType: z.string().regex(/^[a-z0-9_]{1,64}$/).nullable(),
    /** Desempata cuando hay varias iguales: la más cercana a este punto. */
    near: vec.nullable(), timeout
  }).refine(s => s.name.trim() || s.entityType, { path: ['name'], message: 'Escribí el nombre del NPC' }),
  z.object({ type: z.literal('approach'), distance: z.number().min(1, 'Mínimo 1').max(16, 'Máximo 16'), timeout }),
  z.object({ type: z.literal('lookEntity') }),
  z.object({ type: z.literal('interactEntity') }),
  z.object({ type: z.literal('waitMenu'), title: text(100), timeout }),
  z.object({ type: z.literal('clickItem'), by: z.enum(['name', 'slot']), name: text(100), slot: z.number().int().min(0).max(200), button, timeout })
    .refine(s => s.by === 'slot' || s.name.trim(), { path: ['name'], message: 'Escribí el nombre del objeto' }),
  z.object({ type: z.literal('closeMenu') }),
  z.object({ type: z.literal('waitServer'), timeout }),
  z.object({ type: z.literal('useHotbar'), by: z.enum(['name', 'slot']), name: text(100), slot: z.number().int().min(0).max(8), timeout })
    .refine(s => s.by === 'slot' || s.name.trim(), { path: ['name'], message: 'Escribí el nombre del objeto' }),
  z.object({ type: z.literal('command'), text: text(256).refine(s => s.trim(), 'Escribí un comando o mensaje').refine(s => !PASSWORD_COMMAND.test(s), 'Para contraseñas usá Login del servidor: acá quedarían sin cifrar') }),
  z.object({ type: z.literal('wait'), seconds: seconds(0.1, 3600) }),
  z.object({ type: z.literal('waitChat'), text: text(200).refine(s => s.trim(), 'Escribí el texto a esperar'), timeout }),
  z.object({ type: z.literal('walkTo'), x: coord, y: coord, z: coord, timeout }),
  z.object({ type: z.literal('look'), yaw: z.number().min(-180).max(180), pitch: z.number().min(-90).max(90) }),
  z.object({ type: z.literal('interactBlock'), x: coord, y: coord, z: coord })
])
export type Step = z.infer<typeof stepSchema>
export type StepType = Step['type']
export const MAX_STEPS = 100
const steps = z.array(stepSchema).min(1, 'Agregá al menos una acción').max(MAX_STEPS, `Máximo ${MAX_STEPS} acciones`)

export const sequenceInputSchema = z.object({
  name: z.string().trim().min(1, 'Ingresá un nombre').max(48, 'Máximo 48 caracteres'),
  /** «host:puerto» en minúsculas, o null para cualquier servidor. */
  server: z.string().max(270).nullable(),
  steps
})
export type SequenceInput = z.infer<typeof sequenceInputSchema>
export interface Sequence extends SequenceInput { id: string; createdAt: number; updatedAt: number }
export const runSequenceSchema = z.union([z.object({ sequenceId: z.string().min(1).max(64) }), z.object({ name: z.string().max(48), steps })])

export const serverKey = (t: { host: string; port: number }) => `${t.host.toLowerCase()}:${t.port}`

export const STEP_INFO: Record<StepType, { label: string; make: () => Step }> = {
  waitLobby: { label: 'Esperar a entrar a la lobby', make: () => ({ type: 'waitLobby', seconds: 3 }) },
  find: { label: 'Buscar un NPC', make: () => ({ type: 'find', name: '', entityType: null, near: null, timeout: 20 }) },
  approach: { label: 'Caminar hacia el NPC', make: () => ({ type: 'approach', distance: 2, timeout: 30 }) },
  lookEntity: { label: 'Mirar al NPC', make: () => ({ type: 'lookEntity' }) },
  interactEntity: { label: 'Interactuar con el NPC', make: () => ({ type: 'interactEntity' }) },
  waitMenu: { label: 'Esperar que se abra el menú', make: () => ({ type: 'waitMenu', title: '', timeout: 10 }) },
  clickItem: { label: 'Elegir un objeto del menú', make: () => ({ type: 'clickItem', by: 'name', name: '', slot: 0, button: 'left', timeout: 10 }) },
  closeMenu: { label: 'Cerrar el menú', make: () => ({ type: 'closeMenu' }) },
  waitServer: { label: 'Esperar el ingreso a la modalidad', make: () => ({ type: 'waitServer', timeout: 30 }) },
  useHotbar: { label: 'Usar un objeto de la hotbar', make: () => ({ type: 'useHotbar', by: 'slot', name: '', slot: 0, timeout: 10 }) },
  command: { label: 'Ejecutar un comando', make: () => ({ type: 'command', text: '' }) },
  wait: { label: 'Esperar un tiempo', make: () => ({ type: 'wait', seconds: 2 }) },
  waitChat: { label: 'Esperar un mensaje', make: () => ({ type: 'waitChat', text: '', timeout: 30 }) },
  walkTo: { label: 'Caminar a coordenadas', make: () => ({ type: 'walkTo', x: 0, y: 64, z: 0, timeout: 60 }) },
  look: { label: 'Mirar en una dirección', make: () => ({ type: 'look', yaw: 0, pitch: 0 }) },
  interactBlock: { label: 'Interactuar con un bloque', make: () => ({ type: 'interactBlock', x: 0, y: 64, z: 0 }) }
}

const makeAll = (...types: StepType[]) => types.map(t => STEP_INFO[t].make())
export const TEMPLATES: { name: string; description: string; steps: () => Step[] }[] = [
  { name: 'Entrar por un NPC', description: 'Busca al NPC, abre su menú y elige la modalidad.', steps: () => makeAll('waitLobby', 'find', 'approach', 'interactEntity', 'waitMenu', 'clickItem', 'waitServer') },
  { name: 'Entrar con la brújula', description: 'Usa un objeto de la hotbar que abre el menú.', steps: () => makeAll('waitLobby', 'useHotbar', 'waitMenu', 'clickItem', 'waitServer') },
  { name: 'Entrar con un comando', description: 'Por ejemplo /server survival.', steps: () => makeAll('waitLobby', 'command', 'waitServer') }
]

export const describeStep = (s: Step): string => {
  const at = (v: Vec) => `${Math.floor(v.x)}, ${Math.floor(v.y)}, ${Math.floor(v.z)}`
  switch (s.type) {
    case 'waitLobby': return 'Esperar la lobby'
    case 'find': return `Buscar «${s.name || s.entityType}»`
    case 'waitMenu': return s.title ? `Esperar el menú «${s.title}»` : 'Esperar el menú'
    case 'clickItem': return `Clic ${s.button === 'left' ? 'izquierdo' : 'derecho'} en ${s.by === 'name' ? `«${s.name}»` : `el slot ${s.slot}`}`
    case 'useHotbar': return s.by === 'name' ? `Usar «${s.name}»` : `Usar el slot ${s.slot + 1} de la hotbar`
    case 'command': return `Enviar ${s.text}`
    case 'wait': return `Esperar ${s.seconds} s`
    case 'waitChat': return `Esperar «${s.text}»`
    case 'walkTo': return `Caminar a ${at(s)}`
    case 'interactBlock': return `Interactuar con el bloque ${at(s)}`
    default: return STEP_INFO[s.type].label
  }
}

const SMALL_CAPS = new Map([...'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ'].map((c, i) => [c, 'abcdefghijklmnopqrstuvwyz'[i]!]))
/** Para comparar nombres del juego sin colores, acentos, mayúsculas ni tipografías decorativas. */
export const plainName = (s: string) => [...s.replace(/§#[0-9a-f]{6}|§./gi, '').normalize('NFKD')].map(c => SMALL_CAPS.get(c) ?? c).join('')
  .replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
export const nameMatches = (name: string, wanted: string) => plainName(name).includes(plainName(wanted))
