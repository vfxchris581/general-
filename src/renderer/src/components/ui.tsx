import type { ReactNode } from 'react'
import type { CameraStatus } from '@shared/types'

const ICONS: Record<string, string> = {
  dashboard: 'M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z',
  live: 'M15 10l5-3v10l-5-3v3H3V7h12z',
  recordings: 'M12 3a9 9 0 100 18 9 9 0 000-18zm0 4v5l4 2',
  cameras: 'M4 7h3l2-2h6l2 2h3v12H4zM12 10a3 3 0 100 6 3 3 0 000-6z',
  notifications: 'M12 3a6 6 0 00-6 6v4l-2 3h16l-2-3V9a6 6 0 00-6-6zM10 19a2 2 0 004 0',
  settings: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L6 8.5 4 8l-1 3 2 1v0l-2 1 1 3 2-.5 1.5 1.5-.5 2 3 1 1-2h2l1 2 3-1-.5-2 1.5-1.5 2 .5 1-3z',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  fullscreen: 'M3 8V3h5M21 8V3h-5M3 16v5h5M21 16v5h-5',
  close: 'M5 5l14 14M19 5L5 19',
  mute: 'M4 9h4l5-4v14l-5-4H4zM17 9l4 6M21 9l-4 6',
  volume: 'M4 9h4l5-4v14l-5-4H4zM16 8a5 5 0 010 8M19 5a9 9 0 010 14',
  record: 'M12 7a5 5 0 100 10 5 5 0 000-10z',
  snapshot: 'M4 7h3l2-2h6l2 2h3v12H4zM12 10a3 3 0 100 6 3 3 0 000-6z',
  refresh: 'M20 12a8 8 0 11-2.3-5.7M20 4v5h-5',
  up: 'M12 6l6 8H6z',
  down: 'M12 18l-6-8h12z',
  left: 'M6 12l8-6v12z',
  right: 'M18 12l-8 6V6z',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  mic: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM6 11a6 6 0 0012 0M12 17v4',
  play: 'M7 4l13 8-13 8z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  rewind: 'M11 6l-8 6 8 6zM21 6l-8 6 8 6z',
  forward: 'M13 6l8 6-8 6zM3 6l8 6-8 6z',
  download: 'M12 4v11M7 10l5 5 5-5M4 20h16',
  folder: 'M3 6h6l2 2h10v11H3z',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  web: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  siren: 'M7 17V11a5 5 0 0110 0v6M5 17h14v3H5zM12 2v3M4 6l2 2M20 6l-2 2',
  power: 'M12 3v9M6.5 6.5a8 8 0 1011 0'
}

export function Icon({ name, size = 18 }: { name: keyof typeof ICONS | string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name] ?? ''} />
    </svg>
  )
}

const STATUS_LABEL: Record<CameraStatus, string> = {
  online: 'Online',
  offline: 'Offline',
  connecting: 'Connecting',
  streaming: 'Streaming',
  error: 'Error'
}

export function StatusBadge({ status }: { status: CameraStatus }) {
  return (
    <span className={`status status-${status}`}>
      <span className="dot" />
      {STATUS_LABEL[status]}
    </span>
  )
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <label className={`toggle ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="track">
        <span className="thumb" />
      </span>
      {label && <span className="toggle-label">{label}</span>}
    </label>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  )
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}
