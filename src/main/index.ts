import { BrowserWindow, Notification, app, dialog, ipcMain, net, protocol, safeStorage, session, shell } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { WyzeApi, WyzeEvents, WyzeEventName } from '@shared/ipc'
import type { ControlAction, LoginRequest, PtzPreset, SavedLayout, WyzeEvent } from '@shared/types'
import { AuthService } from './auth/authService'
import { CredentialStore } from './auth/credentialStore'
import { CameraRegistry } from './cameras/cameraRegistry'
import { WyzeClient } from './cloud/wyzeClient'
import { ControlService } from './controls/controlService'
import { MotionMonitor } from './notifications/motionMonitor'
import { recordingPath } from './recordings/paths'
import { RecordingService } from './recordings/recordingService'
import { SettingsService, defaultSettings } from './settings/settingsService'
import { JsonStore } from './store/jsonStore'
import { Sidecar, resolveSidecarPath } from './streaming/sidecar'
import { StreamService, StreamUnavailableError } from './streaming/streamService'
import { createLogger, initLogger } from './util/logger'

protocol.registerSchemesAsPrivileged([
  { scheme: 'wyzerec', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

if (!app.requestSingleInstanceLock()) app.quit()

const userData = app.getPath('userData')
const logFile = initLogger(join(userData, 'logs'))
const log = createLogger('app')

const WEB_VIEW_URL = 'https://my.wyze.com/live'
const WYZE_HOSTS = /(^|\.)(wyze\.com|wyzecam\.com|wyzeapi\.com)$/i

// ---------- services ----------
const client = new WyzeClient()
const credentials = new CredentialStore(join(userData, 'account.json'), {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (s) => safeStorage.encryptString(s).toString('base64'),
  decrypt: (s) => safeStorage.decryptString(Buffer.from(s, 'base64'))
})
const auth = new AuthService(client, credentials)
const settings = new SettingsService(join(userData, 'settings.json'), defaultSettings(join(app.getPath('videos'), 'Wyze Desktop Monitor')))
const registry = new CameraRegistry(join(userData, 'cameras.json'), client)
const sidecar = new Sidecar(
  resolveSidecarPath({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() }),
  join(userData, 'runtime')
)
const streams = new StreamService(sidecar, registry)
const controls = new ControlService(registry, client, sidecar, streams)
const recordings = new RecordingService(() => settings.get().recordingsDir, registry, client, sidecar, streams)
const motion = new MotionMonitor(join(userData, 'notifications.json'), client, registry, () => settings.get())
const presets = new JsonStore<Record<string, PtzPreset[]>>(join(userData, 'ptz-presets.json'), {})

let mainWindow: BrowserWindow | null = null

function send<K extends WyzeEventName>(event: K, payload: WyzeEvents[K]) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(`wyze-event:${event}`, payload)
}

auth.on('state', (s) => {
  send('auth', s)
  if (s.status === 'signed_in') {
    void registry.refresh()
    registry.startAutoRefresh()
    motion.start()
  } else if (s.status === 'signed_out') {
    motion.stop()
    recordings.stopAll()
    registry.clear()
    streams.clear()
  }
})
registry.on('changed', (cams) => send('cameras', cams))
sidecar.on('status', (s) => send('sidecar', s))
recordings.on('changed', (a) => send('recordings', a))
recordings.on('saved', () => send('recordingSaved', null))
motion.on('history', (h) => send('history', h))
motion.on('alert', (item) => {
  send('alert', item)
  if (!Notification.isSupported()) return
  const n = new Notification({
    title: `${item.kind === 'other' ? 'Event' : item.kind[0].toUpperCase() + item.kind.slice(1)} detected`,
    body: `${item.cameraName} · ${new Date(item.timestamp).toLocaleTimeString()}`,
    silent: !settings.get().alertSound
  })
  n.on('click', () => {
    showWindow()
    send('navigate', { page: 'live', mac: item.mac })
  })
  n.show()
})

// ---------- IPC ----------
const str = (v: unknown, max = 512) => (typeof v === 'string' ? v.slice(0, max) : '')
const bool = (v: unknown) => v === true
const isMac = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(v)
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

const handlers: WyzeApi = {
  authState: async () => auth.state,
  login: async (req: LoginRequest) =>
    auth.login({ email: str(req?.email), password: str(req?.password), keyId: str(req?.keyId), apiKey: str(req?.apiKey), remember: bool(req?.remember) }),
  requestSms: () => auth.requestSms(),
  submitMfa: (method, code) => auth.submitMfa(method === 'sms' ? 'sms' : 'totp', str(code, 16)),
  logout: async () => {
    auth.logout()
    return auth.state
  },
  canPersistCredentials: async () => credentials.canPersist(),

  listCameras: async () => registry.list(),
  refreshCameras: async () => ({ cameras: await registry.refresh(), error: registry.lastError }),
  renameCamera: async (mac, alias) => {
    if (isMac(mac)) registry.rename(mac, str(alias, 64))
    return registry.list()
  },
  setCameraHidden: async (mac, hidden) => {
    if (isMac(mac)) registry.setHidden(mac, bool(hidden))
    return registry.list()
  },
  setCameraNotifications: async (mac, enabled) => {
    if (isMac(mac)) registry.setNotifications(mac, bool(enabled))
    return registry.list()
  },

  sidecarStatus: async () => sidecar.status,
  streamEndpoint: async (mac, quality) => {
    if (!isMac(mac)) return { ok: false, error: 'Invalid camera.' }
    try {
      return { ok: true, endpoint: await streams.endpoint(mac, quality === 'sd' ? 'sd' : 'hd') }
    } catch (e) {
      if (!(e instanceof StreamUnavailableError)) log.warn('stream endpoint failed', e)
      return { ok: false, error: errMsg(e) }
    }
  },
  openWebView: async () => openWebView(),

  control: async (mac, action: ControlAction) => {
    if (!isMac(mac) || !action || typeof action.action !== 'string') return { ok: false, error: 'Invalid request.' }
    return controls.run(mac, action)
  },
  ptzPresets: async (mac) => presets.get()[str(mac, 40)] ?? [],
  savePtzPreset: async (mac, preset) => {
    if (!isMac(mac)) return []
    const clean: PtzPreset = {
      id: str(preset?.id, 64) || `p${Date.now()}`,
      name: str(preset?.name, 40) || 'Preset',
      vertical: Math.min(40, Math.max(0, Math.round(Number(preset?.vertical) || 0))),
      horizontal: Math.min(350, Math.max(0, Math.round(Number(preset?.horizontal) || 0)))
    }
    const list = [...(presets.get()[mac] ?? []).filter((p) => p.id !== clean.id), clean].slice(0, 12)
    presets.update({ [mac]: list })
    return list
  },
  deletePtzPreset: async (mac, id) => {
    if (!isMac(mac)) return []
    const list = (presets.get()[mac] ?? []).filter((p) => p.id !== id)
    presets.update({ [mac]: list })
    return list
  },

  listEvents: async (macs, from, to) => {
    try {
      const list = Array.isArray(macs) ? macs.filter(isMac) : []
      return { ok: true, events: await recordings.listEvents(list, Number(from) || 0, Number(to) || Date.now()) }
    } catch (e) {
      log.warn('list events failed', e)
      return { ok: false, error: errMsg(e) }
    }
  },
  downloadEvent: async (ev: WyzeEvent) => {
    try {
      return { ok: true, recording: await recordings.downloadEvent(ev) }
    } catch (e) {
      return { ok: false, error: errMsg(e) }
    }
  },
  startRecording: async (mac) => {
    if (!isMac(mac)) return { ok: false, error: 'Invalid camera.' }
    try {
      await recordings.start(mac)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: errMsg(e) }
    }
  },
  stopRecording: async (mac) => recordings.stop(str(mac, 40)),
  activeRecordings: async () => recordings.activeRecordings(),
  listRecordings: async () => recordings.list(),
  deleteRecording: async (id) => recordings.delete(str(id, 1024)),
  revealRecording: async (id) => {
    const file = recordings.resolveFile(str(id, 1024))
    if (file) shell.showItemInFolder(file)
  },
  saveSnapshot: async (mac, dataUrl) => {
    const cam = isMac(mac) ? registry.get(mac) : undefined
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(typeof dataUrl === 'string' ? dataUrl : '')
    if (!cam || !m || m[1].length > 30_000_000) return { ok: false, error: 'Invalid snapshot.' }
    const file = recordingPath(settings.get().recordingsDir, cam.displayName, Date.now(), 'live').replace(/ live\.mp4$/, ' snapshot.png')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, Buffer.from(m[1], 'base64'))
    return { ok: true, path: file }
  },

  notifications: async () => motion.items(),
  markNotificationsRead: async () => motion.markAllRead(),
  clearNotifications: async () => {
    motion.clear()
    return []
  },

  getSettings: async () => settings.get(),
  updateSettings: async (patch) => settings.update(patch ?? {}),
  chooseRecordingsDir: async () => {
    if (!mainWindow) return settings.get()
    const r = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'], defaultPath: settings.get().recordingsDir })
    return r.canceled || !r.filePaths[0] ? settings.get() : settings.update({ recordingsDir: r.filePaths[0] })
  },
  listLayouts: async () => settings.layouts(),
  saveLayout: async (layout: SavedLayout) => settings.saveLayout(layout),
  deleteLayout: async (id) => settings.deleteLayout(str(id, 64)),

  openExternal: async (url) => {
    try {
      const u = new URL(str(url, 2048))
      if (u.protocol === 'https:') await shell.openExternal(u.toString())
    } catch {
      /* ignore invalid URLs */
    }
  },
  openLogs: async () => shell.showItemInFolder(logFile),
  appInfo: async () => ({ version: app.getVersion(), platform: process.platform, arch: process.arch, logFile })
}

for (const [name, fn] of Object.entries(handlers)) {
  ipcMain.handle(`wyze:${name}`, (event, ...args) => {
    // Only the app's own window may call privileged APIs.
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('unauthorised sender')
    return (fn as (...a: unknown[]) => unknown)(...args)
  })
}

// ---------- windows ----------
function showWindow() {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function hardenWebContents(win: BrowserWindow, allowNavigation: (url: URL) => boolean) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url)
      if (u.protocol === 'https:') void shell.openExternal(u.toString())
    } catch {
      /* ignore */
    }
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    try {
      if (!allowNavigation(new URL(url))) e.preventDefault()
    } catch {
      e.preventDefault()
    }
  })
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#0b0e13',
    title: 'Wyze Desktop Monitor',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false
    }
  })
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    if (settings.get().launchFullscreen) mainWindow?.setFullScreen(true)
  })
  mainWindow.on('closed', () => (mainWindow = null))
  const devUrl = process.env.ELECTRON_RENDERER_URL
  hardenWebContents(mainWindow, (u) => Boolean(devUrl && u.origin === new URL(devUrl).origin))
  if (devUrl) void mainWindow.loadURL(devUrl)
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

let webViewWindow: BrowserWindow | null = null
function openWebView() {
  if (webViewWindow && !webViewWindow.isDestroyed()) {
    webViewWindow.focus()
    return
  }
  webViewWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Wyze Web View',
    backgroundColor: '#0b0e13',
    webPreferences: { partition: 'persist:wyze-web-view', contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  // Wyze's own site; only Wyze domains may load inside this window.
  hardenWebContents(webViewWindow, (u) => u.protocol === 'https:' && WYZE_HOSTS.test(u.hostname))
  webViewWindow.on('closed', () => (webViewWindow = null))
  void webViewWindow.loadURL(WEB_VIEW_URL)
}

function installSecurityHooks() {
  const ses = session.defaultSession
  // Microphone only for the main window (two-way audio). Everything else is denied.
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    const isMain = mainWindow && wc === mainWindow.webContents
    const audioOnly = permission === 'media' && (details as { mediaTypes?: string[] }).mediaTypes?.every((t) => t === 'audio')
    cb(Boolean(isMain && (audioOnly || permission === 'notifications' || permission === 'fullscreen')))
  })
  // Authenticate the renderer's video connections to the local streaming engine.
  const filter = { urls: [`http://127.0.0.1:${sidecar.apiPort}/*`, `ws://127.0.0.1:${sidecar.apiPort}/*`] }
  ses.webRequest.onBeforeSendHeaders(filter, (details, cb) => {
    cb({ requestHeaders: { ...details.requestHeaders, Authorization: sidecar.authHeader() } })
  })
  protocol.handle('wyzerec', (req) => {
    const id = new URL(req.url).pathname.replace(/^\//, '')
    const file = recordings.resolveFile(id)
    if (!file) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString(), { headers: req.headers })
  })
}

// ---------- lifecycle ----------
app.on('second-instance', () => showWindow())

app.whenReady().then(async () => {
  log.info(`starting v${app.getVersion()} on ${process.platform}/${process.arch}`)
  await sidecar.start()
  installSecurityHooks()
  const restoring = auth.restore() // sets the 'restoring' state synchronously
  createMainWindow()
  await restoring
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

let quitting = false
app.on('will-quit', (e) => {
  if (quitting) return
  e.preventDefault()
  quitting = true
  motion.stop()
  registry.stopAutoRefresh()
  recordings.stopAll()
  void sidecar.stop().finally(() => app.exit(0))
})
