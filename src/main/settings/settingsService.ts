import type { AppSettings, LayoutKind, SavedLayout } from '@shared/types'
import { LAYOUT_KINDS, fitSlots } from '@shared/layouts'
import { JsonStore } from '../store/jsonStore'

export function defaultSettings(recordingsDir: string): AppSettings {
  return {
    defaultQuality: 'hd',
    gridQuality: 'sd',
    startMuted: true,
    volume: 0.8,
    motionAlerts: true,
    alertSound: true,
    pollIntervalSec: 30,
    recordingsDir,
    activeLayoutId: null,
    launchFullscreen: false
  }
}

/** Validates a partial settings update coming from the renderer. */
export function sanitizeSettings(current: AppSettings, patch: Partial<AppSettings>): AppSettings {
  const next = { ...current }
  if (patch.defaultQuality === 'hd' || patch.defaultQuality === 'sd') next.defaultQuality = patch.defaultQuality
  if (patch.gridQuality === 'hd' || patch.gridQuality === 'sd') next.gridQuality = patch.gridQuality
  if (typeof patch.startMuted === 'boolean') next.startMuted = patch.startMuted
  if (typeof patch.volume === 'number' && Number.isFinite(patch.volume)) next.volume = Math.min(1, Math.max(0, patch.volume))
  if (typeof patch.motionAlerts === 'boolean') next.motionAlerts = patch.motionAlerts
  if (typeof patch.alertSound === 'boolean') next.alertSound = patch.alertSound
  if (typeof patch.pollIntervalSec === 'number' && Number.isFinite(patch.pollIntervalSec))
    next.pollIntervalSec = Math.round(Math.min(300, Math.max(20, patch.pollIntervalSec)))
  if (typeof patch.recordingsDir === 'string' && patch.recordingsDir.trim()) next.recordingsDir = patch.recordingsDir
  if (patch.activeLayoutId === null || typeof patch.activeLayoutId === 'string') next.activeLayoutId = patch.activeLayoutId
  if (typeof patch.launchFullscreen === 'boolean') next.launchFullscreen = patch.launchFullscreen
  return next
}

export function sanitizeLayout(l: SavedLayout): SavedLayout {
  const kind: LayoutKind = LAYOUT_KINDS.includes(l.kind) ? l.kind : 4
  return {
    id: String(l.id || `layout-${Date.now()}`).slice(0, 64),
    name: String(l.name || 'Layout').slice(0, 64),
    kind,
    slots: fitSlots(Array.isArray(l.slots) ? l.slots.map((s) => (typeof s === 'string' ? s : null)) : [], kind)
  }
}

interface Doc {
  settings: AppSettings
  layouts: SavedLayout[]
}

export class SettingsService {
  private store: JsonStore<Doc>

  constructor(file: string, defaults: AppSettings) {
    this.store = new JsonStore<Doc>(file, { settings: defaults, layouts: [] })
    this.store.update({ settings: { ...defaults, ...this.store.get().settings } })
  }

  get(): AppSettings {
    return this.store.get().settings
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const settings = sanitizeSettings(this.get(), patch)
    this.store.update({ settings })
    return settings
  }

  layouts(): SavedLayout[] {
    return this.store.get().layouts
  }

  saveLayout(layout: SavedLayout): SavedLayout[] {
    const clean = sanitizeLayout(layout)
    const layouts = [...this.layouts().filter((l) => l.id !== clean.id), clean]
    this.store.update({ layouts })
    return layouts
  }

  deleteLayout(id: string): SavedLayout[] {
    const layouts = this.layouts().filter((l) => l.id !== id)
    this.store.update({ layouts })
    return layouts
  }
}
