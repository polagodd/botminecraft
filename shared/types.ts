/** Tipos compartidos entre backend y frontend. */
import type { Step } from './sequences.ts'

export type AuthType = 'offline' | 'microsoft'

export type BotStatus =
  | 'offline'
  | 'queued'
  | 'authenticating'
  | 'connecting'
  | 'online'
  | 'reconnecting'
  | 'stopping'
  | 'error'

export const ACTIVE_STATUSES: readonly BotStatus[] = ['queued', 'authenticating', 'connecting', 'online', 'reconnecting', 'stopping']
export const STARTING_STATUSES: readonly BotStatus[] = ['queued', 'authenticating', 'connecting', 'reconnecting']

export type DisconnectKind = 'manual' | 'transient' | 'kicked' | 'banned' | 'permanent' | 'auth'

export interface BotRecord {
  id: string
  name: string
  username: string
  auth: AuthType
  /** Perfil de servidor enlazado: si existe, host/puerto/versión salen del perfil. */
  serverId: string | null
  host: string
  port: number
  /** 'auto' o una versión concreta como '1.21.5'. */
  version: string
  group: string | null
  autoStart: boolean
  profileName: string | null
  profileId: string | null
  createdAt: number
  updatedAt: number
}

export interface Vec { x: number; y: number; z: number }

export interface BotStats {
  deaths: number
  respawns: number
  uptimeMs: number
  disconnects: number
  reconnects: number
  sessions: number
  errors: number
  distance: number
  lastConnectedAt: number | null
}

export type PluginState = 'disabled' | 'idle' | 'running' | 'waiting' | 'error'

export interface PluginStatus {
  id: string
  enabled: boolean
  state: PluginState
  detail: string | null
}

export interface DeathInfo {
  at: number
  cause: string | null
  position: Vec | null
  dimension: string | null
  respawnedAt: number | null
  respawnPosition: Vec | null
}

export interface BotError {
  kind: DisconnectKind
  message: string
  hint: string | null
}

export interface MicrosoftPrompt {
  userCode: string
  verificationUri: string
  expiresAt: number
}

export type ControlKey = 'forward' | 'back' | 'left' | 'right' | 'jump' | 'sneak' | 'sprint'
export const CONTROL_KEYS: readonly ControlKey[] = ['forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint']

export interface BotLive {
  id: string
  status: BotStatus
  detail: string | null
  error: BotError | null
  attempt: number
  nextAttemptAt: number | null
  connectedAt: number | null
  gameVersion: string | null
  protocol: number | null
  ping: number | null
  alive: boolean
  health: number | null
  food: number | null
  saturation: number | null
  level: number | null
  position: Vec | null
  yaw: number | null
  pitch: number | null
  dimension: string | null
  gameMode: string | null
  sleeping: boolean
  quickBarSlot: number | null
  heldItem: string | null
  controls: ControlKey[]
  lastDeath: DeathInfo | null
  stats: BotStats
  plugins: PluginStatus[]
  microsoft: MicrosoftPrompt | null
  sequence: SequenceProgress | null
  recording: RecordingView | null
  /** Caminata automática en curso. */
  walking: boolean
}

export interface SequenceProgress {
  id: string | null
  name: string
  state: 'running' | 'done' | 'error' | 'stopped'
  /** Paso actual, desde 1. */
  step: number
  total: number
  label: string
  attempt: number
  error: string | null
}
/** Resultado de una acción del control general en cada bot. */
export interface GroupResult extends ActionResult { id: string }
export interface RecordingView { active: boolean; steps: Step[]; notice: string | null }

export type EntityKind = 'npc' | 'player' | 'mob' | 'object' | 'hologram'
export interface EntityView {
  /** ID de red: solo vale mientras dure la conexión. */
  id: number
  kind: EntityKind
  type: string
  typeName: string
  name: string
  nameMotd: string | null
  /** Hologramas que flotan sobre la entidad, de arriba hacia abajo. */
  labels: string[]
  position: Vec
  distance: number
  reachable: boolean
}

export interface BotView extends BotRecord {
  /** Host, puerto y versión efectivos (resueltos desde el perfil si está enlazado). */
  target: { host: string; port: number; version: string; serverName: string | null }
  live: BotLive
}

export interface ServerRecord {
  id: string
  name: string
  host: string
  port: number
  version: string
  auth: AuthType
  icon: string
  defaults: ServerDefaults
  createdAt: number
  updatedAt: number
}

export interface ServerDefaults {
  presetId: string | null
  group: string | null
  autoStart: boolean
}

export interface ServerStatus {
  online: boolean
  checkedAt: number
  latency: number | null
  versionName: string | null
  protocol: number | null
  /** Versión de Minecraft que corresponde a ese protocolo, si se conoce. */
  resolvedVersion: string | null
  supported: boolean
  compatible: boolean
  compatibilityNote: string | null
  players: { online: number; max: number } | null
  motd: string | null
  favicon: string | null
  error: string | null
}

export type EventCategory = 'server' | 'chat' | 'command' | 'connection' | 'error' | 'death' | 'respawn' | 'plugin' | 'action'
export const EVENT_CATEGORIES: readonly EventCategory[] = ['server', 'chat', 'command', 'connection', 'error', 'death', 'respawn', 'plugin', 'action']
export type EventLevel = 'info' | 'success' | 'warn' | 'error'

export interface BotEvent {
  id: number
  botId: string
  ts: number
  category: EventCategory
  level: EventLevel
  message: string
  data: Record<string, unknown> | null
}

export interface PluginConfigEntry { enabled: boolean; config: Record<string, unknown> }
export type PluginConfigMap = Record<string, PluginConfigEntry>

export interface Preset {
  id: string
  name: string
  description: string
  icon: string
  builtin: boolean
  /** Los presets de fábrica son de solo lectura, salvo Custom. */
  readonly: boolean
  plugins: PluginConfigMap
  createdAt: number
  updatedAt: number
}

export interface ItemView {
  slot: number
  name: string
  displayName: string
  customName: string | null
  count: number
  stackSize: number
  maxDurability: number | null
  durabilityLeft: number | null
  enchants: { name: string; level: number }[]
  /** Nombre y descripción con códigos § de color. */
  nameMotd: string | null
  lore: string[]
  /** Textura de una cabeza de jugador en textures.minecraft.net. */
  head: string | null
}

export interface InventoryView {
  available: boolean
  version: string | null
  selectedHotbar: number | null
  /** Ventana 0: 5-8 armadura, 9-35 principal, 36-44 hotbar, 45 mano secundaria. */
  slots: (ItemView | null)[]
  container: { title: string; /** Ítem que el bot sostiene con el cursor. */ cursor: ItemView | null; titleMotd: string; type: string; slots: (ItemView | null)[]; inventoryStart: number } | null
}

export type ActionOutcome = 'accepted' | 'rejected' | 'unconfirmed'
export interface ActionResult { outcome: ActionOutcome; message: string }

export interface ScannedBlock extends Vec { name: string; displayName: string; distance: number; interactive: boolean; reachable: boolean }
export interface WorldScan {
  center: Vec
  radius: number
  version: string
  /** Bloque superior visible por columna, fila = z, columna = x. */
  grid: ({ name: string; y: number } | null)[][]
  blocks: ScannedBlock[]
}

export interface SystemSample { ts: number; cpu: number; rss: number; heap: number; online: number }
export interface SystemInfo {
  startedAt: number
  sample: SystemSample | null
  totalMemory: number
  cpuCount: number
}

export interface AppSettings {
  maxConcurrentBots: number
  connectSpacingMs: number
  viewDistance: number
  eventRetention: number
  sidebarCollapsed: boolean
  dashboardView: 'grid' | 'list'
  reduceMotion: boolean
}

export interface StatsBucket {
  start: number
  deaths: number
  respawns: number
  uptimeMs: number
  disconnects: number
  reconnects: number
  errors: number
  distance: number
}

/** Subirla cuando la interfaz necesite algo nuevo del servidor: así avisa si falta reiniciar la aplicación. */
export const API_REVISION = 3
export interface Bootstrap {
  revision: number
  bots: BotView[]
  servers: ServerRecord[]
  presets: Preset[]
  settings: AppSettings
  versions: string[]
  system: SystemInfo
}
