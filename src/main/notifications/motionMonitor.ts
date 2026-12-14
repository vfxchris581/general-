import { EventEmitter } from 'node:events'
import type { NotificationItem, WyzeEvent } from '@shared/types'
import type { CameraRegistry } from '../cameras/cameraRegistry'
import { RateLimitError, type WyzeClient } from '../cloud/wyzeClient'
import { toEvent } from '../cloud/mappers'
import { JsonStore } from '../store/jsonStore'
import { createLogger } from '../util/logger'

const log = createLogger('motion')
const HISTORY_LIMIT = 500
const OVERLAP_MS = 60_000

interface HistoryDoc {
  items: NotificationItem[]
}

/**
 * Wyze has no push API for third-party apps, so motion alerts come from polling
 * the event list. The poll interval is user-configurable (minimum 20 s) to stay
 * well inside Wyze's rate limits.
 */
export class MotionMonitor extends EventEmitter {
  private history: JsonStore<HistoryDoc>
  private seen = new Set<string>()
  private since = Date.now()
  private timer: NodeJS.Timeout | null = null
  private running = false
  private pausedUntil = 0

  constructor(
    file: string,
    private client: WyzeClient,
    private registry: CameraRegistry,
    private settings: () => { motionAlerts: boolean; pollIntervalSec: number }
  ) {
    super()
    this.history = new JsonStore<HistoryDoc>(file, { items: [] })
    for (const i of this.history.get().items) this.seen.add(i.id)
  }

  items(): NotificationItem[] {
    return this.history.get().items
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.since = Date.now() - OVERLAP_MS
    this.schedule(5_000)
  }

  stop(): void {
    this.running = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private schedule(ms: number) {
    if (!this.running) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.poll(), ms)
    this.timer.unref?.()
  }

  private intervalMs(): number {
    const sec = Math.min(300, Math.max(20, this.settings().pollIntervalSec || 30))
    return sec * 1000
  }

  async poll(): Promise<WyzeEvent[]> {
    const fresh: WyzeEvent[] = []
    try {
      const s = this.settings()
      const macs = this.registry
        .list()
        .filter((c) => c.notificationsEnabled && !c.hidden)
        .map((c) => c.mac)
      if (!s.motionAlerts || macs.length === 0 || Date.now() < this.pausedUntil) return fresh
      const now = Date.now()
      const raw = await this.client.getEvents({ macs, begin: this.since, end: now + OVERLAP_MS, count: 20, newestFirst: false })
      const name = (mac: string) => this.registry.get(mac)?.displayName ?? mac
      for (const r of raw) {
        const ev = toEvent(r, name)
        if (!ev || this.seen.has(ev.id)) continue
        this.seen.add(ev.id)
        fresh.push(ev)
      }
      if (fresh.length) {
        this.since = Math.max(this.since, ...fresh.map((e) => e.timestamp)) - OVERLAP_MS
        this.record(fresh)
      } else {
        this.since = Math.max(this.since, now - OVERLAP_MS)
      }
      if (this.seen.size > 4000) this.seen = new Set([...this.seen].slice(-2000))
    } catch (e) {
      if (e instanceof RateLimitError) {
        this.pausedUntil = e.resetAt
        log.warn('rate limited by Wyze; pausing motion polling')
      } else {
        log.warn('motion poll failed', e)
      }
    } finally {
      this.schedule(this.intervalMs())
    }
    return fresh
  }

  private record(events: WyzeEvent[]) {
    const items: NotificationItem[] = events.map((e) => ({
      id: e.id,
      mac: e.mac,
      cameraName: e.cameraName,
      timestamp: e.timestamp,
      kind: e.kind,
      thumbnailUrl: e.thumbnailUrl,
      read: false
    }))
    const all = [...items, ...this.history.get().items].sort((a, b) => b.timestamp - a.timestamp).slice(0, HISTORY_LIMIT)
    this.history.set({ items: all })
    for (const item of items) this.emit('alert', item)
    this.emit('history', all)
  }

  markAllRead(): NotificationItem[] {
    const items = this.history.get().items.map((i) => ({ ...i, read: true }))
    this.history.set({ items })
    this.emit('history', items)
    return items
  }

  clear(): void {
    this.history.set({ items: [] })
    this.emit('history', [])
  }
}
