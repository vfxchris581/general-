import type {
  ActiveRecording,
  AppSettings,
  AuthState,
  Camera,
  ControlAction,
  ControlResult,
  LocalRecording,
  LoginRequest,
  MfaMethod,
  NotificationItem,
  PtzPreset,
  SavedLayout,
  SidecarStatus,
  StreamEndpoint,
  StreamQuality,
  WyzeEvent
} from './types'

/** Request/response methods exposed to the renderer as window.wyze.<name>(...). */
export interface WyzeApi {
  authState(): Promise<AuthState>
  login(req: LoginRequest): Promise<AuthState>
  requestSms(): Promise<AuthState>
  submitMfa(method: MfaMethod, code: string): Promise<AuthState>
  logout(): Promise<AuthState>
  canPersistCredentials(): Promise<boolean>

  listCameras(): Promise<Camera[]>
  refreshCameras(): Promise<{ cameras: Camera[]; error: string | null }>
  renameCamera(mac: string, alias: string): Promise<Camera[]>
  setCameraHidden(mac: string, hidden: boolean): Promise<Camera[]>
  setCameraNotifications(mac: string, enabled: boolean): Promise<Camera[]>

  sidecarStatus(): Promise<SidecarStatus>
  streamEndpoint(mac: string, quality: StreamQuality): Promise<{ ok: true; endpoint: StreamEndpoint } | { ok: false; error: string }>
  openWebView(): Promise<void>

  control(mac: string, action: ControlAction): Promise<ControlResult>
  ptzPresets(mac: string): Promise<PtzPreset[]>
  savePtzPreset(mac: string, preset: PtzPreset): Promise<PtzPreset[]>
  deletePtzPreset(mac: string, id: string): Promise<PtzPreset[]>

  listEvents(macs: string[], from: number, to: number): Promise<{ ok: true; events: WyzeEvent[] } | { ok: false; error: string }>
  downloadEvent(ev: WyzeEvent): Promise<{ ok: true; recording: LocalRecording } | { ok: false; error: string }>
  startRecording(mac: string): Promise<{ ok: true } | { ok: false; error: string }>
  stopRecording(mac: string): Promise<void>
  activeRecordings(): Promise<ActiveRecording[]>
  listRecordings(): Promise<LocalRecording[]>
  deleteRecording(id: string): Promise<boolean>
  revealRecording(id: string): Promise<void>
  saveSnapshot(mac: string, pngDataUrl: string): Promise<{ ok: true; path: string } | { ok: false; error: string }>

  notifications(): Promise<NotificationItem[]>
  markNotificationsRead(): Promise<NotificationItem[]>
  clearNotifications(): Promise<NotificationItem[]>

  getSettings(): Promise<AppSettings>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  chooseRecordingsDir(): Promise<AppSettings>
  listLayouts(): Promise<SavedLayout[]>
  saveLayout(layout: SavedLayout): Promise<SavedLayout[]>
  deleteLayout(id: string): Promise<SavedLayout[]>

  openExternal(url: string): Promise<void>
  openLogs(): Promise<void>
  appInfo(): Promise<{ version: string; platform: string; arch: string; logFile: string }>
}

export const API_METHODS: (keyof WyzeApi)[] = [
  'authState',
  'login',
  'requestSms',
  'submitMfa',
  'logout',
  'canPersistCredentials',
  'listCameras',
  'refreshCameras',
  'renameCamera',
  'setCameraHidden',
  'setCameraNotifications',
  'sidecarStatus',
  'streamEndpoint',
  'openWebView',
  'control',
  'ptzPresets',
  'savePtzPreset',
  'deletePtzPreset',
  'listEvents',
  'downloadEvent',
  'startRecording',
  'stopRecording',
  'activeRecordings',
  'listRecordings',
  'deleteRecording',
  'revealRecording',
  'saveSnapshot',
  'notifications',
  'markNotificationsRead',
  'clearNotifications',
  'getSettings',
  'updateSettings',
  'chooseRecordingsDir',
  'listLayouts',
  'saveLayout',
  'deleteLayout',
  'openExternal',
  'openLogs',
  'appInfo'
]

/** Push events from main to renderer. */
export interface WyzeEvents {
  auth: AuthState
  cameras: Camera[]
  sidecar: SidecarStatus
  recordings: ActiveRecording[]
  recordingSaved: null
  alert: NotificationItem
  history: NotificationItem[]
  navigate: { page: string; mac?: string }
}

export type WyzeEventName = keyof WyzeEvents

export const EVENT_NAMES: WyzeEventName[] = ['auth', 'cameras', 'sidecar', 'recordings', 'recordingSaved', 'alert', 'history', 'navigate']

export interface WyzeBridge extends WyzeApi {
  on<K extends WyzeEventName>(event: K, cb: (payload: WyzeEvents[K]) => void): () => void
}
