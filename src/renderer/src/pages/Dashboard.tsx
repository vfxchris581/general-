import { useEffect, useMemo, useRef, useState } from 'react'
import type { LayoutKind, SavedLayout } from '@shared/types'
import { LAYOUT_KINDS, autoFill, defaultLayout, fitSlots, gridGeometry, swapSlots } from '@shared/layouts'
import { CameraTile } from '../components/CameraTile'
import { EmptyState, Icon } from '../components/ui'
import { useApp } from '../state'

/** Multi-camera monitoring grid: 1, 2, 4, 8 or 16 cameras, rearrangeable and saveable. */
export function Dashboard() {
  const { cameras, settings, layouts, setLayouts, setSettings, refreshCameras } = useApp()
  const visible = useMemo(() => cameras.filter((c) => !c.hidden), [cameras])
  const macs = useMemo(() => visible.map((c) => c.mac), [visible])
  const [layout, setLayout] = useState<SavedLayout | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [newName, setNewName] = useState('')
  const gridRef = useRef<HTMLDivElement>(null)

  // Choose the saved active layout, or build a default from the current cameras.
  useEffect(() => {
    if (layout || !settings) return
    const saved = layouts.find((l) => l.id === settings.activeLayoutId)
    if (saved) setLayout(saved)
    else if (macs.length) setLayout(defaultLayout(macs))
  }, [layout, layouts, settings, macs])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setExpanded(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (visible.length === 0) {
    return (
      <EmptyState title="No cameras yet">
        <p>Cameras on your Wyze account appear here automatically.</p>
        <button className="btn" onClick={() => void refreshCameras()}>
          <Icon name="refresh" /> Refresh cameras
        </button>
      </EmptyState>
    )
  }
  if (!layout) return null

  const kind = layout.kind
  const geo = gridGeometry(kind)
  const slots = fitSlots(layout.slots, kind)
  const quality = settings?.gridQuality ?? 'sd'
  const byMac = new Map(visible.map((c) => [c.mac, c]))

  const update = (next: Partial<SavedLayout>) => setLayout({ ...layout, ...next })
  const changeKind = (k: LayoutKind) => update({ kind: k, slots: autoFill(fitSlots(slots, k), macs) })

  const persist = async (l: SavedLayout) => {
    setLayouts(await window.wyze.saveLayout(l))
    setSettings(await window.wyze.updateSettings({ activeLayoutId: l.id }))
  }

  const expandedCam = expanded ? byMac.get(expanded) : undefined

  return (
    <div className="dashboard">
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Layout">
          {LAYOUT_KINDS.map((k) => (
            <button key={k} className={k === kind ? 'active' : ''} onClick={() => changeKind(k)} title={`${k}-camera layout`}>
              {k}
            </button>
          ))}
        </div>
        <button className="btn small" onClick={() => update({ slots: autoFill(slots.map(() => null), macs) })}>
          Auto-fill
        </button>
        <div className="segmented" aria-label="Grid quality">
          {(['sd', 'hd'] as const).map((q) => (
            <button key={q} className={quality === q ? 'active' : ''} onClick={async () => setSettings(await window.wyze.updateSettings({ gridQuality: q }))}>
              {q.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <select
          value={layouts.some((l) => l.id === layout.id) ? layout.id : ''}
          onChange={async (e) => {
            const l = layouts.find((x) => x.id === e.target.value)
            if (l) {
              setLayout(l)
              setSettings(await window.wyze.updateSettings({ activeLayoutId: l.id }))
            }
          }}
        >
          <option value="">Saved layouts…</option>
          {layouts.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <input placeholder="Layout name" value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)} />
        <button
          className="btn small"
          onClick={async () => {
            const name = newName.trim() || layout.name
            const id = layouts.some((l) => l.id === layout.id && l.name === name) ? layout.id : `layout-${Date.now()}`
            const l = { ...layout, id, name, slots }
            setLayout(l)
            await persist(l)
            setNewName('')
          }}
        >
          Save layout
        </button>
        {layouts.some((l) => l.id === layout.id) && (
          <button
            className="btn small ghost"
            onClick={async () => {
              setLayouts(await window.wyze.deleteLayout(layout.id))
              setSettings(await window.wyze.updateSettings({ activeLayoutId: null }))
              setLayout(defaultLayout(macs))
            }}
          >
            Delete
          </button>
        )}
        <button className="btn small" title="Full screen grid" onClick={() => void gridRef.current?.requestFullscreen()}>
          <Icon name="fullscreen" />
        </button>
      </div>

      <div
        ref={gridRef}
        className={`grid ${geo.featured ? 'featured' : ''}`}
        style={{ gridTemplateColumns: `repeat(${geo.columns}, 1fr)`, gridTemplateRows: `repeat(${geo.rows}, 1fr)` }}
      >
        {slots.map((mac, i) => {
          const cam = mac ? byMac.get(mac) : undefined
          return (
            <div
              key={i}
              className={`slot ${geo.featured && i === 0 ? 'slot-featured' : ''} ${dragFrom === i ? 'dragging' : ''}`}
              draggable={Boolean(cam)}
              onDragStart={() => setDragFrom(i)}
              onDragEnd={() => setDragFrom(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragFrom !== null) update({ slots: swapSlots(slots, dragFrom, i) })
                setDragFrom(null)
              }}
            >
              {cam ? (
                <>
                  {expanded ? <div className="tile paused">{cam.displayName}</div> : <CameraTile cam={cam} quality={quality} onExpand={() => setExpanded(cam.mac)} />}
                  <button className="slot-clear" title="Remove from this slot" onClick={() => update({ slots: slots.map((s, j) => (j === i ? null : s)) })}>
                    <Icon name="close" size={14} />
                  </button>
                </>
              ) : (
                <div className="tile empty-slot">
                  <select value="" onChange={(e) => update({ slots: slots.map((s, j) => (j === i ? e.target.value : s)) })}>
                    <option value="">Add camera…</option>
                    {visible.map((c) => (
                      <option key={c.mac} value={c.mac}>
                        {c.displayName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {expandedCam && (
        <div className="expanded" onDoubleClick={() => setExpanded(null)}>
          <button className="expanded-close btn small" onClick={() => setExpanded(null)}>
            <Icon name="close" /> Back to grid (Esc)
          </button>
          <CameraTile cam={expandedCam} quality={settings?.defaultQuality ?? 'hd'} large />
        </div>
      )}
    </div>
  )
}
