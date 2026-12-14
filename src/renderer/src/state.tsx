import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type {
  ActiveRecording,
  AppSettings,
  AuthState,
  Camera,
  CameraStatus,
  NotificationItem,
  SavedLayout,
  SidecarStatus
} from '@shared/types'
import type { PlayerPhase } from './player/wyzeVideo'

export type Page = 'dashboard' | 'live' | 'recordings' | 'cameras' | 'notifications' | 'settings'

interface AppState {
  auth: AuthState
  cameras: Camera[]
  sidecar: SidecarStatus
  settings: AppSettings | null
  layouts: SavedLayout[]
  recording: ActiveRecording[]
  history: NotificationItem[]
  page: Page
  focusMac: string | null
  cameraError: string | null
  toast: string | null
  setPage: (p: Page, mac?: string) => void
  setCameras: (c: Camera[]) => void
  setSettings: (s: AppSettings) => void
  setLayouts: (l: SavedLayout[]) => void
  setHistory: (h: NotificationItem[]) => void
  refreshCameras: () => Promise<void>
  showToast: (msg: string) => void
  reportPhase: (playerId: string, mac: string, phase: PlayerPhase | null) => void
  statusOf: (cam: Camera) => CameraStatus
}

const Ctx = createContext<AppState | null>(null)

export function useApp(): AppState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside provider')
  return v
}

let audioCtx: AudioContext | null = null
function chime() {
  try {
    audioCtx ??= new AudioContext()
    const o = audioCtx.createOscillator()
    const g = audioCtx.createGain()
    o.type = 'sine'
    o.frequency.setValueAtTime(880, audioCtx.currentTime)
    o.frequency.setValueAtTime(1320, audioCtx.currentTime + 0.12)
    g.gain.setValueAtTime(0.0001, audioCtx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.4)
    o.connect(g).connect(audioCtx.destination)
    o.start()
    o.stop(audioCtx.currentTime + 0.42)
  } catch {
    /* audio unavailable */
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthState>({ status: 'restoring' })
  const [cameras, setCameras] = useState<Camera[]>([])
  const [sidecar, setSidecar] = useState<SidecarStatus>({ state: 'starting', restarts: 0 })
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [layouts, setLayouts] = useState<SavedLayout[]>([])
  const [recording, setRecording] = useState<ActiveRecording[]>([])
  const [history, setHistory] = useState<NotificationItem[]>([])
  const [page, setPageState] = useState<Page>('dashboard')
  const [focusMac, setFocusMac] = useState<string | null>(null)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  // playerId -> { mac, phase }: lets every view show connecting/streaming status per camera.
  const [phases, setPhases] = useState<Record<string, { mac: string; phase: PlayerPhase }>>({})

  const api = window.wyze

  useEffect(() => {
    void api.authState().then(setAuth)
    void api.listCameras().then(setCameras)
    void api.sidecarStatus().then(setSidecar)
    void api.getSettings().then(setSettings)
    void api.listLayouts().then(setLayouts)
    void api.activeRecordings().then(setRecording)
    void api.notifications().then(setHistory)
    const offs = [
      api.on('auth', setAuth),
      api.on('cameras', setCameras),
      api.on('sidecar', setSidecar),
      api.on('recordings', setRecording),
      api.on('history', setHistory),
      api.on('navigate', ({ page: p, mac }) => {
        setPageState(p as Page)
        if (mac) setFocusMac(mac)
      }),
      api.on('alert', () => {
        void api.getSettings().then((s) => {
          if (s.alertSound && document.hasFocus()) chime()
        })
      })
    ]
    return () => offs.forEach((off) => off())
  }, [api])

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 4000)
  }, [])

  const refreshCameras = useCallback(async () => {
    const r = await api.refreshCameras()
    setCameras(r.cameras)
    setCameraError(r.error)
    if (r.error) showToast(`Could not refresh cameras: ${r.error}`)
  }, [api, showToast])

  const reportPhase = useCallback((playerId: string, mac: string, phase: PlayerPhase | null) => {
    setPhases((prev) => {
      if (phase === null) {
        if (!(playerId in prev)) return prev
        const next = { ...prev }
        delete next[playerId]
        return next
      }
      if (prev[playerId]?.phase === phase && prev[playerId]?.mac === mac) return prev
      return { ...prev, [playerId]: { mac, phase } }
    })
  }, [])

  const statusOf = useCallback(
    (cam: Camera): CameraStatus => {
      if (!cam.online) return 'offline'
      const mine = Object.values(phases).filter((p) => p.mac === cam.mac)
      if (mine.some((p) => p.phase === 'streaming')) return 'streaming'
      if (mine.some((p) => p.phase === 'connecting')) return 'connecting'
      if (mine.some((p) => p.phase === 'error')) return 'error'
      return 'online'
    },
    [phases]
  )

  const setPage = useCallback((p: Page, mac?: string) => {
    setPageState(p)
    if (mac) setFocusMac(mac)
  }, [])

  const value = useMemo<AppState>(
    () => ({
      auth,
      cameras,
      sidecar,
      settings,
      layouts,
      recording,
      history,
      page,
      focusMac,
      cameraError,
      toast,
      setPage,
      setCameras,
      setSettings,
      setLayouts,
      setHistory,
      refreshCameras,
      showToast,
      reportPhase,
      statusOf
    }),
    [auth, cameras, sidecar, settings, layouts, recording, history, page, focusMac, cameraError, toast, setPage, refreshCameras, showToast, reportPhase, statusOf]
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
