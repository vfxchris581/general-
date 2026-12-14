import { useCallback, useEffect, useMemo, useState } from 'react'
import type { LocalRecording, WyzeEvent } from '@shared/types'
import { PlaybackPane } from '../components/PlaybackPane'
import { EmptyState, Icon, formatBytes } from '../components/ui'
import { useApp } from '../state'

const DAY = 24 * 60 * 60 * 1000

function dayInputValue(ts: number) {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function startOfDay(value: string) {
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** 24-hour strip with a marker per event; click a marker to play it. */
function Timeline({ dayStart, events, selected, onSelect }: { dayStart: number; events: WyzeEvent[]; selected: string | null; onSelect: (e: WyzeEvent) => void }) {
  return (
    <div className="timeline" aria-label="Events timeline">
      {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => (
        <span key={h} className="tick" style={{ left: `${(h / 24) * 100}%` }}>
          {String(h).padStart(2, '0')}:00
        </span>
      ))}
      {events.map((e) => (
        <button
          key={e.id}
          className={`marker kind-${e.kind} ${selected === e.id ? 'active' : ''}`}
          style={{ left: `${((e.timestamp - dayStart) / DAY) * 100}%` }}
          title={`${e.cameraName} · ${e.kind} · ${new Date(e.timestamp).toLocaleTimeString()}`}
          onClick={() => onSelect(e)}
        />
      ))}
    </div>
  )
}

export function Recordings() {
  const { cameras, focusMac, recording, showToast } = useApp()
  const [tab, setTab] = useState<'cloud' | 'local'>('cloud')
  const [day, setDay] = useState(dayInputValue(Date.now()))
  const [mac, setMac] = useState<string>(focusMac ?? '')
  const [events, setEvents] = useState<WyzeEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedEvent, setSelectedEvent] = useState<WyzeEvent | null>(null)
  const [local, setLocal] = useState<LocalRecording[]>([])
  const [selectedLocal, setSelectedLocal] = useState<LocalRecording | null>(null)

  const dayStart = startOfDay(day)

  const loadEvents = useCallback(async () => {
    setLoading(true)
    setError(null)
    const r = await window.wyze.listEvents(mac ? [mac] : [], dayStart, Math.min(dayStart + DAY, Date.now()))
    setLoading(false)
    if (r.ok) setEvents(r.events)
    else {
      setEvents([])
      setError(r.error)
    }
  }, [mac, dayStart])

  const loadLocal = useCallback(async () => setLocal(await window.wyze.listRecordings()), [])

  useEffect(() => {
    if (tab === 'cloud') void loadEvents()
    else void loadLocal()
  }, [tab, loadEvents, loadLocal])
  useEffect(() => window.wyze.on('recordingSaved', () => void loadLocal()), [loadLocal])

  const localGroups = useMemo(() => {
    const groups = new Map<string, LocalRecording[]>()
    for (const r of local) {
      if (mac && r.mac && r.mac !== mac) continue
      const key = `${r.cameraName} · ${new Date(r.startedAt).toLocaleDateString()}`
      groups.set(key, [...(groups.get(key) ?? []), r])
    }
    return [...groups.entries()]
  }, [local, mac])

  return (
    <div className="recordings">
      <div className="toolbar">
        <div className="segmented">
          <button className={tab === 'cloud' ? 'active' : ''} onClick={() => setTab('cloud')}>
            Wyze cloud events
          </button>
          <button className={tab === 'local' ? 'active' : ''} onClick={() => setTab('local')}>
            Saved on this computer
          </button>
        </div>
        <select value={mac} onChange={(e) => setMac(e.target.value)}>
          <option value="">All cameras</option>
          {cameras.map((c) => (
            <option key={c.mac} value={c.mac}>
              {c.displayName}
            </option>
          ))}
        </select>
        {tab === 'cloud' && (
          <>
            <button className="btn small" onClick={() => setDay(dayInputValue(startOfDay(day) - DAY))}>
              ‹
            </button>
            <input type="date" value={day} max={dayInputValue(Date.now())} onChange={(e) => e.target.value && setDay(e.target.value)} />
            <button className="btn small" disabled={dayStart + DAY > Date.now()} onClick={() => setDay(dayInputValue(dayStart + DAY))}>
              ›
            </button>
            <button className="btn small" onClick={() => void loadEvents()}>
              <Icon name="refresh" /> Reload
            </button>
          </>
        )}
        {recording.length > 0 && <span className="rec-badge">● Recording {recording.length} camera(s)</span>}
      </div>

      <div className="recordings-body">
        <div className="recordings-list">
          {tab === 'cloud' ? (
            <>
              <Timeline dayStart={dayStart} events={events} selected={selectedEvent?.id ?? null} onSelect={setSelectedEvent} />
              {loading && <p className="muted">Loading events…</p>}
              {error && <p className="warn">{error}</p>}
              {!loading && !error && events.length === 0 && (
                <EmptyState title="No events this day">Wyze stores motion and sound event clips in the cloud. Without a subscription, clips are short and have a cool-down between them.</EmptyState>
              )}
              <div className="event-grid">
                {events.map((e) => (
                  <button key={e.id} className={`event-card ${selectedEvent?.id === e.id ? 'active' : ''}`} onClick={() => setSelectedEvent(e)}>
                    {e.thumbnailUrl ? <img src={e.thumbnailUrl} alt="" loading="lazy" /> : <div className="no-thumb" />}
                    <span className="event-meta">
                      <strong>{new Date(e.timestamp).toLocaleTimeString()}</strong>
                      <span>
                        {e.cameraName} · {e.kind}
                        {e.videoUrl ? '' : ' · photo only'}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : localGroups.length === 0 ? (
            <EmptyState title="Nothing saved yet">Use Record on the Live Cameras page, or download a cloud event clip.</EmptyState>
          ) : (
            localGroups.map(([group, items]) => (
              <div key={group} className="local-group">
                <h4>{group}</h4>
                {items.map((r) => (
                  <div key={r.id} className={`local-item ${selectedLocal?.id === r.id ? 'active' : ''}`}>
                    <button className="local-name" onClick={() => setSelectedLocal(r)}>
                      <Icon name="play" size={14} /> {new Date(r.startedAt).toLocaleTimeString()} · {r.source === 'live' ? 'Live recording' : 'Event clip'} · {formatBytes(r.sizeBytes)}
                    </button>
                    <button title="Show in folder" onClick={() => void window.wyze.revealRecording(r.id)}>
                      <Icon name="folder" size={16} />
                    </button>
                    <button
                      title="Delete"
                      onClick={async () => {
                        if (await window.wyze.deleteRecording(r.id)) {
                          if (selectedLocal?.id === r.id) setSelectedLocal(null)
                          void loadLocal()
                        }
                      }}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>

        {tab === 'cloud' ? (
          selectedEvent && !selectedEvent.videoUrl ? (
            <div className="playback">
              <div className="playback-title">{selectedEvent.cameraName} · {new Date(selectedEvent.timestamp).toLocaleString()}</div>
              {selectedEvent.thumbnailUrl ? <img className="event-still" src={selectedEvent.thumbnailUrl} alt="Event snapshot" /> : <p className="muted">No media for this event.</p>}
            </div>
          ) : (
            <PlaybackPane
              src={selectedEvent?.videoUrl ?? null}
              title={selectedEvent ? `${selectedEvent.cameraName} · ${new Date(selectedEvent.timestamp).toLocaleString()}` : ''}
              actions={
                selectedEvent?.videoUrl && (
                  <button
                    className="btn small"
                    onClick={async () => {
                      const r = await window.wyze.downloadEvent(selectedEvent)
                      showToast(r.ok ? `Saved ${r.recording.fileName}` : r.error)
                    }}
                  >
                    <Icon name="download" /> Save to computer
                  </button>
                )
              }
            />
          )
        ) : (
          <PlaybackPane src={selectedLocal?.fileUrl ?? null} title={selectedLocal ? selectedLocal.fileName : ''} />
        )}
      </div>
    </div>
  )
}
