import { EmptyState, Toggle } from '../components/ui'
import { useApp } from '../state'

export function Notifications() {
  const { history, setHistory, cameras, setCameras, settings, setSettings, setPage } = useApp()
  const unread = history.filter((h) => !h.read).length

  return (
    <div className="notifications">
      <div className="toolbar">
        <Toggle checked={settings?.motionAlerts ?? true} label="Motion alerts" onChange={async (v) => setSettings(await window.wyze.updateSettings({ motionAlerts: v }))} />
        <Toggle checked={settings?.alertSound ?? true} label="Alert sound" onChange={async (v) => setSettings(await window.wyze.updateSettings({ alertSound: v }))} />
        <span className="spacer" />
        <button className="btn small" disabled={unread === 0} onClick={async () => setHistory(await window.wyze.markNotificationsRead())}>
          Mark all read
        </button>
        <button className="btn small ghost" disabled={history.length === 0} onClick={async () => setHistory(await window.wyze.clearNotifications())}>
          Clear history
        </button>
      </div>

      <div className="notif-body">
        <div className="notif-list">
          {history.length === 0 ? (
            <EmptyState title="No alerts yet">Motion and sound events from your cameras will show up here and as desktop notifications. Wyze is checked every {settings?.pollIntervalSec ?? 30} seconds.</EmptyState>
          ) : (
            history.map((n) => (
              <button key={n.id} className={`notif ${n.read ? '' : 'unread'}`} onClick={() => setPage('recordings', n.mac)}>
                {n.thumbnailUrl ? <img src={n.thumbnailUrl} alt="" loading="lazy" /> : <div className="no-thumb" />}
                <span>
                  <strong>
                    {n.kind === 'other' ? 'Event' : n.kind[0].toUpperCase() + n.kind.slice(1)} · {n.cameraName}
                  </strong>
                  <span className="muted">{new Date(n.timestamp).toLocaleString()}</span>
                </span>
              </button>
            ))
          )}
        </div>
        <aside className="notif-side">
          <h4>Alerts per camera</h4>
          {cameras.map((c) => (
            <div className="setting-row" key={c.mac}>
              <span>{c.displayName}</span>
              <Toggle checked={c.notificationsEnabled} onChange={async (v) => setCameras(await window.wyze.setCameraNotifications(c.mac, v))} />
            </div>
          ))}
        </aside>
      </div>
    </div>
  )
}
