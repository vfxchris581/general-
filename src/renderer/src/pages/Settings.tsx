import { useEffect, useState } from 'react'
import { Toggle } from '../components/ui'
import { useApp } from '../state'

export function Settings() {
  const { settings, setSettings, auth, sidecar } = useApp()
  const [info, setInfo] = useState<{ version: string; platform: string; arch: string } | null>(null)
  useEffect(() => void window.wyze.appInfo().then(setInfo), [])
  if (!settings) return null
  const update = async (patch: Parameters<typeof window.wyze.updateSettings>[0]) => setSettings(await window.wyze.updateSettings(patch))

  return (
    <div className="settings">
      <section className="card">
        <h3>Account</h3>
        <p>{auth.status === 'signed_in' ? `Signed in as ${auth.email}` : 'Not signed in'}</p>
        <button className="btn" onClick={() => void window.wyze.logout()}>
          Sign out
        </button>
        <p className="muted small">Signing out removes your saved credentials and tokens from this computer.</p>
      </section>

      <section className="card">
        <h3>Video</h3>
        <div className="setting-row">
          <span>Single-camera quality</span>
          <div className="segmented">
            {(['hd', 'sd'] as const).map((q) => (
              <button key={q} className={settings.defaultQuality === q ? 'active' : ''} onClick={() => void update({ defaultQuality: q })}>
                {q.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <div className="setting-row">
          <span>Grid quality (lower uses less CPU and bandwidth)</span>
          <div className="segmented">
            {(['sd', 'hd'] as const).map((q) => (
              <button key={q} className={settings.gridQuality === q ? 'active' : ''} onClick={() => void update({ gridQuality: q })}>
                {q.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <div className="setting-row">
          <span>Start single-camera view muted</span>
          <Toggle checked={settings.startMuted} onChange={(v) => void update({ startMuted: v })} />
        </div>
        <div className="setting-row">
          <span>Volume</span>
          <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => void update({ volume: Number(e.target.value) })} />
        </div>
        <div className="setting-row">
          <span>Open in full screen</span>
          <Toggle checked={settings.launchFullscreen} onChange={(v) => void update({ launchFullscreen: v })} />
        </div>
      </section>

      <section className="card">
        <h3>Alerts</h3>
        <div className="setting-row">
          <span>Check Wyze for new events every</span>
          <select value={settings.pollIntervalSec} onChange={(e) => void update({ pollIntervalSec: Number(e.target.value) })}>
            {[20, 30, 60, 120, 300].map((s) => (
              <option key={s} value={s}>
                {s < 60 ? `${s} seconds` : `${s / 60} minute${s > 60 ? 's' : ''}`}
              </option>
            ))}
          </select>
        </div>
        <p className="muted small">Wyze offers no push notifications to third-party apps, so alerts arrive within this interval. Shorter intervals use more of Wyze’s API rate limit.</p>
      </section>

      <section className="card">
        <h3>Recordings folder</h3>
        <p className="mono">{settings.recordingsDir}</p>
        <button className="btn" onClick={async () => setSettings(await window.wyze.chooseRecordingsDir())}>
          Change folder…
        </button>
        <p className="muted small">Saved as Camera / Date / time.mp4.</p>
      </section>

      <section className="card">
        <h3>About</h3>
        <p>
          Wyze Desktop Monitor {info?.version} · {info?.platform}/{info?.arch}
        </p>
        <p>
          Streaming engine: <strong>{sidecar.state}</strong>
          {sidecar.restarts > 0 ? ` (restarted ${sidecar.restarts}×)` : ''}
          {sidecar.message ? ` — ${sidecar.message}` : ''}
        </p>
        <div className="row">
          <button className="btn small" onClick={() => void window.wyze.openLogs()}>
            Show log file
          </button>
          <button className="btn small ghost" onClick={() => void window.wyze.openExternal('https://github.com/vfxchris581/general-')}>
            Project on GitHub
          </button>
        </div>
        <p className="muted small">Not affiliated with or endorsed by Wyze Labs. Live video uses go2rtc (MIT licence).</p>
      </section>
    </div>
  )
}
