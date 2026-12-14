import { EventEmitter } from 'node:events'
import type { Camera } from '@shared/types'
import type { WyzeClient } from '../cloud/wyzeClient'
import { type LocalCameraPrefs, type StreamSecrets, toCamera, toStreamSecrets } from '../cloud/mappers'
import { JsonStore } from '../store/jsonStore'
import { createLogger } from '../util/logger'

const log = createLogger('cameras')

interface RegistryDoc {
  prefs: Record<string, LocalCameraPrefs>
  /** Last known camera list (no secrets) so the app can show cameras before the cloud answers. */
  known: Camera[]
}

/**
 * Source of truth for the user's cameras: Wyze cloud discovery merged with local
 * preferences (renames, hidden cameras, per-camera alerts). Streaming secrets
 * live only in memory.
 */
export class CameraRegistry extends EventEmitter {
  private doc: JsonStore<RegistryDoc>
  private cameras = new Map<string, Camera>()
  private secrets = new Map<string, StreamSecrets>()
  private timer: NodeJS.Timeout | null = null
  lastError: string | null = null

  constructor(
    file: string,
    private client: WyzeClient
  ) {
    super()
    this.doc = new JsonStore<RegistryDoc>(file, { prefs: {}, known: [] })
    for (const c of this.doc.get().known) this.cameras.set(c.mac, { ...c, online: false })
  }

  list(): Camera[] {
    return [...this.cameras.values()].sort((a, b) => a.displayName.localeCompare(b.displayName))
  }

  get(mac: string): Camera | undefined {
    return this.cameras.get(mac)
  }

  streamSecrets(mac: string): StreamSecrets | undefined {
    return this.secrets.get(mac)
  }

  async refresh(): Promise<Camera[]> {
    try {
      const devices = await this.client.getDevices()
      const prefs = this.doc.get().prefs
      const next = new Map<string, Camera>()
      this.secrets.clear()
      for (const d of devices) {
        next.set(d.mac, toCamera(d, prefs[d.mac]))
        const s = toStreamSecrets(d)
        if (s) this.secrets.set(d.mac, s)
      }
      this.cameras = next
      this.lastError = null
      this.doc.update({ known: this.list() })
      log.info(`discovered ${next.size} camera(s)`)
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e)
      log.warn('camera refresh failed', e)
    }
    this.emit('changed', this.list())
    return this.list()
  }

  startAutoRefresh(intervalMs = 120_000): void {
    this.stopAutoRefresh()
    this.timer = setInterval(() => void this.refresh(), intervalMs)
    this.timer.unref?.()
  }

  stopAutoRefresh(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private patchPrefs(mac: string, patch: LocalCameraPrefs): Camera | undefined {
    const doc = this.doc.get()
    const prefs = { ...doc.prefs, [mac]: { ...doc.prefs[mac], ...patch } }
    this.doc.update({ prefs })
    const cam = this.cameras.get(mac)
    if (cam) {
      const p = prefs[mac]
      const updated: Camera = {
        ...cam,
        displayName: p.alias?.trim() || cam.nickname,
        hidden: p.hidden === true,
        notificationsEnabled: p.notifications !== false
      }
      this.cameras.set(mac, updated)
      this.doc.update({ known: this.list() })
      this.emit('changed', this.list())
      return updated
    }
    return undefined
  }

  rename(mac: string, alias: string): Camera | undefined {
    return this.patchPrefs(mac, { alias: alias.slice(0, 64) })
  }

  setHidden(mac: string, hidden: boolean): Camera | undefined {
    return this.patchPrefs(mac, { hidden })
  }

  setNotifications(mac: string, enabled: boolean): Camera | undefined {
    return this.patchPrefs(mac, { notifications: enabled })
  }

  /** Forget everything stored locally (used on sign-out). */
  clear(): void {
    this.stopAutoRefresh()
    this.cameras.clear()
    this.secrets.clear()
    this.doc.set({ prefs: this.doc.get().prefs, known: [] })
    this.emit('changed', [])
  }
}
