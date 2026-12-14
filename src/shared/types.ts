export type CameraStatus = 'online' | 'offline' | 'connecting' | 'streaming' | 'error'

export type StreamProtocol = 'tutk' | 'gwell' | 'unknown'

export interface CameraCapabilities {
  /** Native low-latency live video through the bundled streaming engine. */
  liveNative: boolean
  /** Official Wyze Web View in an embedded browser window. */
  webView: boolean
  audio: boolean
  twoWayAudio: boolean
  qualitySwitch: boolean
  ptz: boolean
  ptzPresets: boolean
  panCruise: boolean
  motionTracking: boolean
  nightVision: boolean
  motionDetection: boolean
  siren: boolean
  restart: boolean
}

export interface Camera {
  mac: string
  /** Name set in the Wyze app. */
  nickname: string
  /** Local alias if the user renamed the camera in this app, otherwise the nickname. */
  displayName: string
  model: string
  modelName: string
  firmware: string
  online: boolean
  protocol: StreamProtocol
  dtls: boolean
  /** True when the cloud returned what is needed for a direct local stream. */
  hasLocalStreamInfo: boolean
  battery: boolean
  capabilities: CameraCapabilities
  /** Human-readable explanation when live video is limited for this model. */
  supportNote?: string
  thumbnailUrl?: string
  hidden: boolean
  notificationsEnabled: boolean
  lastSeen: number
}

export type StreamQuality = 'hd' | 'sd'

export interface StreamEndpoint {
  /** ws://127.0.0.1:<port>/api/ws?src=<name> */
  wsUrl: string
  streamName: string
  quality: StreamQuality
}

export type SidecarState = 'stopped' | 'starting' | 'running' | 'restarting' | 'failed' | 'missing'

export interface SidecarStatus {
  state: SidecarState
  message?: string
  restarts: number
}

export type AuthState =
  | { status: 'restoring' }
  | { status: 'signed_out'; error?: string }
  | { status: 'mfa_required'; email: string; methods: MfaMethod[]; error?: string }
  | { status: 'signed_in'; email: string }

export type MfaMethod = 'totp' | 'sms'

export interface LoginRequest {
  email: string
  password: string
  keyId: string
  apiKey: string
  remember: boolean
}

export type EventKind = 'motion' | 'sound' | 'person' | 'vehicle' | 'pet' | 'package' | 'smoke' | 'co' | 'other'

export interface WyzeEvent {
  id: string
  mac: string
  cameraName: string
  timestamp: number
  kind: EventKind
  tags: string[]
  thumbnailUrl?: string
  videoUrl?: string
}

export interface LocalRecording {
  id: string
  fileUrl: string
  fileName: string
  mac: string
  cameraName: string
  startedAt: number
  sizeBytes: number
  source: 'live' | 'cloud-event'
}

export interface ActiveRecording {
  mac: string
  startedAt: number
  bytes: number
}

export interface NotificationItem {
  id: string
  mac: string
  cameraName: string
  timestamp: number
  kind: EventKind
  thumbnailUrl?: string
  read: boolean
}

export type LayoutKind = 1 | 2 | 4 | 8 | 16

export interface SavedLayout {
  id: string
  name: string
  kind: LayoutKind
  /** Camera MAC per slot, null for an empty slot. */
  slots: (string | null)[]
}

export interface AppSettings {
  defaultQuality: StreamQuality
  gridQuality: StreamQuality
  startMuted: boolean
  volume: number
  motionAlerts: boolean
  alertSound: boolean
  pollIntervalSec: number
  recordingsDir: string
  activeLayoutId: string | null
  launchFullscreen: boolean
}

export type ControlAction =
  | { action: 'ptz_move'; pan: 0 | 1 | 2; tilt: 0 | 1 | 2; speed?: number }
  | { action: 'ptz_reset' }
  | { action: 'ptz_goto'; vertical: number; horizontal: number }
  | { action: 'ptz_position' }
  | { action: 'night_vision_get' }
  | { action: 'night_vision_set'; value: 1 | 2 | 3 }
  | { action: 'motion_alarm_get' }
  | { action: 'motion_alarm_set'; value: 1 | 2 }
  | { action: 'motion_tracking_get' }
  | { action: 'motion_tracking_set'; value: 1 | 2 }
  | { action: 'cruise_get' }
  | { action: 'cruise_set'; value: 1 | 2 }
  | { action: 'siren_on' }
  | { action: 'siren_off' }
  | { action: 'restart' }

export interface ControlResult {
  ok: boolean
  result?: unknown
  error?: string
}

export interface PtzPreset {
  id: string
  name: string
  vertical: number
  horizontal: number
}
