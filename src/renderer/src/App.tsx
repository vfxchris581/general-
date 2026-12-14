import { Icon } from './components/ui'
import { CameraManagement } from './pages/CameraManagement'
import { Dashboard } from './pages/Dashboard'
import { LiveCameras } from './pages/LiveCameras'
import { Login } from './pages/Login'
import { Notifications } from './pages/Notifications'
import { Recordings } from './pages/Recordings'
import { Settings } from './pages/Settings'
import { type Page, useApp } from './state'

const NAV: { page: Page; label: string; icon: string }[] = [
  { page: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { page: 'live', label: 'Live Cameras', icon: 'live' },
  { page: 'recordings', label: 'Recordings', icon: 'recordings' },
  { page: 'cameras', label: 'Camera Management', icon: 'cameras' },
  { page: 'notifications', label: 'Notifications', icon: 'notifications' },
  { page: 'settings', label: 'Settings', icon: 'settings' }
]

const ENGINE_LABEL: Record<string, string> = {
  running: 'Streaming engine ready',
  starting: 'Starting streaming engine…',
  restarting: 'Reconnecting streaming engine…',
  failed: 'Streaming engine keeps stopping',
  missing: 'Streaming engine missing',
  stopped: 'Streaming engine stopped'
}

export function App() {
  const { auth, page, setPage, history, sidecar, cameras, statusOf, toast } = useApp()

  if (auth.status === 'restoring') {
    return (
      <div className="login">
        <div className="spinner" />
      </div>
    )
  }
  if (auth.status !== 'signed_in') return <Login />

  const unread = history.filter((h) => !h.read).length
  const online = cameras.filter((c) => !c.hidden && statusOf(c) !== 'offline').length
  const visibleCount = cameras.filter((c) => !c.hidden).length

  return (
    <div className="shell">
      <nav className="sidebar">
        <div className="brand">
          <span className="brand-mark" />
          <span>Wyze Monitor</span>
        </div>
        {NAV.map((n) => (
          <button key={n.page} className={`nav ${page === n.page ? 'active' : ''}`} onClick={() => setPage(n.page)}>
            <Icon name={n.icon} />
            <span>{n.label}</span>
            {n.page === 'notifications' && unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
          </button>
        ))}
        <div className="sidebar-foot">
          <div className="muted small">
            {online}/{visibleCount} cameras online
          </div>
          <div className={`engine engine-${sidecar.state}`} title={sidecar.message}>
            <span className="dot" /> {ENGINE_LABEL[sidecar.state] ?? sidecar.state}
          </div>
        </div>
      </nav>
      <main className="content">
        {sidecar.state === 'missing' && <div className="banner warn">{sidecar.message}</div>}
        {page === 'dashboard' && <Dashboard />}
        {page === 'live' && <LiveCameras />}
        {page === 'recordings' && <Recordings />}
        {page === 'cameras' && <CameraManagement />}
        {page === 'notifications' && <Notifications />}
        {page === 'settings' && <Settings />}
      </main>
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
