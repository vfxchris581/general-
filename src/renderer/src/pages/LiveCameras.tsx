import { useEffect, useMemo, useRef, useState } from 'react'
import type { StreamQuality } from '@shared/types'
import { CameraTile } from '../components/CameraTile'
import { ControlsPanel } from '../components/ControlsPanel'
import { EmptyState, Icon, StatusBadge, formatBytes, formatDuration } from '../components/ui'
import { useApp } from '../state'

/** One camera at a time, large, with every control the model supports. */
export function LiveCameras() {
  const { cameras, focusMac, setPage, settings, statusOf, recording, showToast } = useApp()
  const visible = useMemo(() => cameras.filter((c) => !c.hidden), [cameras])
  const [selected, setSelected] = useState<string | null>(focusMac)
  const [quality, setQuality] = useState<StreamQuality>(settings?.defaultQuality ?? 'hd')
  const [talk, setTalk] = useState(false)
  const [now, setNow] = useState(Date.now())
  const videoEl = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    if (focusMac) setSelected(focusMac)
  }, [focusMac])
  useEffect(() => {
    if (!selected && visible[0]) setSelected(visible[0].mac)
  }, [selected, visible])
  useEffect(() => setTalk(false), [selected])
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])

  if (visible.length === 0) return <EmptyState title="No cameras">Add cameras in the Wyze app, then press Refresh on the Camera Management page.</EmptyState>

  const cam = visible.find((c) => c.mac === selected) ?? visible[0]
  const rec = recording.find((r) => r.mac === cam.mac)
  const canStream = cam.online && cam.capabilities.liveNative

  const snapshot = async () => {
    const v = videoEl.current
    if (!v || !v.videoWidth) return showToast('No video frame to capture yet.')
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    canvas.getContext('2d')?.drawImage(v, 0, 0)
    const r = await window.wyze.saveSnapshot(cam.mac, canvas.toDataURL('image/png'))
    showToast(r.ok ? 'Snapshot saved' : r.error)
  }

  const toggleRecording = async () => {
    if (rec) return void window.wyze.stopRecording(cam.mac)
    const r = await window.wyze.startRecording(cam.mac)
    if (!r.ok) showToast(r.error)
  }

  return (
    <div className="live">
      <aside className="cam-list">
        {visible.map((c) => (
          <button key={c.mac} className={`cam-item ${c.mac === cam.mac ? 'active' : ''}`} onClick={() => setSelected(c.mac)}>
            <span className="cam-item-name">{c.displayName}</span>
            <span className="cam-item-meta">{c.modelName}</span>
            <StatusBadge status={statusOf(c)} />
          </button>
        ))}
      </aside>

      <section className="live-main">
        <CameraTile key={cam.mac} cam={cam} quality={quality} large talk={talk} onVideoElement={(v) => (videoEl.current = v)} />
        <div className="live-bar">
          {cam.capabilities.qualitySwitch && (
            <div className="segmented" aria-label="Quality">
              {(['hd', 'sd'] as const).map((q) => (
                <button key={q} className={quality === q ? 'active' : ''} onClick={() => setQuality(q)}>
                  {q.toUpperCase()}
                </button>
              ))}
            </div>
          )}
          {canStream && (
            <>
              <button className={`btn ${rec ? 'danger' : ''}`} onClick={() => void toggleRecording()}>
                <Icon name="record" /> {rec ? `Stop · ${formatDuration(now - rec.startedAt)} · ${formatBytes(rec.bytes)}` : 'Record'}
              </button>
              <button className="btn" onClick={() => void snapshot()}>
                <Icon name="snapshot" /> Snapshot
              </button>
            </>
          )}
          {canStream && cam.capabilities.twoWayAudio && (
            <button className={`btn ${talk ? 'active' : ''}`} onClick={() => setTalk((t) => !t)} title="Reconnects the stream with your microphone enabled">
              <Icon name="mic" /> {talk ? 'Stop talking' : 'Talk'}
            </button>
          )}
          <span className="spacer" />
          <button className="btn ghost" onClick={() => setPage('recordings', cam.mac)}>
            <Icon name="recordings" /> Recordings
          </button>
          {cam.capabilities.webView && (
            <button className="btn ghost" onClick={() => void window.wyze.openWebView()}>
              <Icon name="web" /> Wyze Web View
            </button>
          )}
        </div>
        {talk && <p className="hint">Two-way audio is on: your microphone is sent to the camera while this is active.</p>}
      </section>

      <aside className="live-side">
        <h3>{cam.displayName}</h3>
        <dl className="facts">
          <dt>Model</dt>
          <dd>{cam.modelName}</dd>
          <dt>Firmware</dt>
          <dd>{cam.firmware || '—'}</dd>
          <dt>Live video</dt>
          <dd>{cam.capabilities.liveNative ? 'Direct (local network)' : 'Not available natively'}</dd>
        </dl>
        {cam.supportNote && <p className="note">{cam.supportNote}</p>}
        <ControlsPanel key={cam.mac} cam={cam} />
      </aside>
    </div>
  )
}
