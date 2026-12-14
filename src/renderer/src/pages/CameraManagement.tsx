import { useState } from 'react'
import { EmptyState, Icon, StatusBadge, Toggle } from '../components/ui'
import { useApp } from '../state'

/** Rename, show/hide and configure alerts for each camera on the account. */
export function CameraManagement() {
  const { cameras, setCameras, refreshCameras, statusOf, cameraError } = useApp()
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  return (
    <div className="manage">
      <div className="toolbar">
        <button
          className="btn"
          disabled={refreshing}
          onClick={async () => {
            setRefreshing(true)
            await refreshCameras()
            setRefreshing(false)
          }}
        >
          <Icon name="refresh" /> {refreshing ? 'Refreshing…' : 'Refresh from Wyze'}
        </button>
        <button className="btn ghost" onClick={() => void window.wyze.openWebView()}>
          <Icon name="web" /> Open Wyze Web View
        </button>
        <span className="spacer" />
        <span className="muted">New cameras are added in the Wyze mobile app; they appear here after a refresh.</span>
      </div>
      {cameraError && <p className="warn">Last refresh failed: {cameraError}</p>}

      {cameras.length === 0 ? (
        <EmptyState title="No cameras found">Press “Refresh from Wyze”. If your cameras still don’t appear, check you signed in with the account that owns them (shared cameras are not listed by Wyze’s API).</EmptyState>
      ) : (
        <table className="cam-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Model</th>
              <th>Status</th>
              <th>Live video</th>
              <th>Alerts</th>
              <th>Shown in app</th>
            </tr>
          </thead>
          <tbody>
            {cameras.map((c) => (
              <tr key={c.mac} className={c.hidden ? 'dim' : ''}>
                <td>
                  {editing === c.mac ? (
                    <form
                      className="row"
                      onSubmit={async (e) => {
                        e.preventDefault()
                        setCameras(await window.wyze.renameCamera(c.mac, name))
                        setEditing(null)
                      }}
                    >
                      <input autoFocus value={name} maxLength={64} onChange={(e) => setName(e.target.value)} placeholder={c.nickname} />
                      <button className="btn small" type="submit">
                        Save
                      </button>
                      <button className="btn small ghost" type="button" onClick={() => setEditing(null)}>
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <button
                      className="link"
                      title="Rename in this app (does not change the name in the Wyze app)"
                      onClick={() => {
                        setEditing(c.mac)
                        setName(c.displayName)
                      }}
                    >
                      {c.displayName}
                    </button>
                  )}
                  {c.displayName !== c.nickname && <div className="muted small">Wyze name: {c.nickname}</div>}
                </td>
                <td>
                  {c.modelName}
                  <div className="muted small">Firmware {c.firmware || '—'}</div>
                </td>
                <td>
                  <StatusBadge status={statusOf(c)} />
                </td>
                <td>
                  {c.capabilities.liveNative ? 'Direct (local)' : c.capabilities.webView ? 'Wyze Web View only' : 'Event clips only'}
                  {c.supportNote && <div className="muted small">{c.supportNote}</div>}
                </td>
                <td>
                  <Toggle checked={c.notificationsEnabled} onChange={async (v) => setCameras(await window.wyze.setCameraNotifications(c.mac, v))} />
                </td>
                <td>
                  <Toggle checked={!c.hidden} onChange={async (v) => setCameras(await window.wyze.setCameraHidden(c.mac, !v))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
