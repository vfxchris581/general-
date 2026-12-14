import { EventEmitter } from 'node:events'
import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ActiveRecording, LocalRecording, WyzeEvent } from '@shared/types'
import type { CameraRegistry } from '../cameras/cameraRegistry'
import type { WyzeClient } from '../cloud/wyzeClient'
import { safeHttpsUrl, toEvent } from '../cloud/mappers'
import type { Sidecar } from '../streaming/sidecar'
import type { StreamService } from '../streaming/streamService'
import { isInside, recordingPath } from './paths'
import { createLogger } from '../util/logger'

const log = createLogger('recordings')
const MAX_EVENT_PAGES = 10

interface Active {
  controller: AbortController
  info: ActiveRecording
  file: string
}

export function recordingUrl(root: string, file: string): string {
  return 'wyzerec://local/' + relative(root, file).split(sep).map(encodeURIComponent).join('/')
}

export class RecordingService extends EventEmitter {
  private active = new Map<string, Active>()

  constructor(
    private getRoot: () => string,
    private registry: CameraRegistry,
    private client: WyzeClient,
    private sidecar: Sidecar,
    private streams: StreamService
  ) {
    super()
  }

  // ---------- Wyze cloud events ----------

  /** Lists cloud events in [from, to], newest first, paging through Wyze's 20-per-request limit. */
  async listEvents(macs: string[], from: number, to: number): Promise<WyzeEvent[]> {
    const targets = macs.length ? macs : this.registry.list().map((c) => c.mac)
    if (targets.length === 0) return []
    const name = (mac: string) => this.registry.get(mac)?.displayName ?? mac
    const out: WyzeEvent[] = []
    const seen = new Set<string>()
    let end = to
    for (let page = 0; page < MAX_EVENT_PAGES; page++) {
      const raw = await this.client.getEvents({ macs: targets, begin: from, end, count: 20, newestFirst: true })
      for (const r of raw) {
        const ev = toEvent(r, name)
        if (ev && !seen.has(ev.id)) {
          seen.add(ev.id)
          out.push(ev)
        }
      }
      if (raw.length < 20) break
      const oldest = Math.min(...out.map((e) => e.timestamp))
      if (!Number.isFinite(oldest) || oldest <= from || oldest >= end) break
      end = oldest - 1
    }
    return out.sort((a, b) => b.timestamp - a.timestamp)
  }

  async downloadEvent(ev: WyzeEvent): Promise<LocalRecording> {
    const url = safeHttpsUrl(ev.videoUrl)
    if (!url) throw new Error('This event has no downloadable video clip.')
    const root = this.getRoot()
    const file = recordingPath(root, ev.cameraName, ev.timestamp || Date.now(), 'event')
    mkdirSync(dirname(file), { recursive: true })
    const res = await fetch(url, { signal: AbortSignal.timeout(120_000) })
    if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status}). The link may have expired; refresh the event list.`)
    await pipeline(Readable.fromWeb(res.body as never), createWriteStream(file))
    log.info(`saved event clip for ${ev.cameraName}`)
    return this.describe(root, file, ev.mac, 'cloud-event')
  }

  // ---------- local recording of live video ----------

  activeRecordings(): ActiveRecording[] {
    return [...this.active.values()].map((a) => a.info)
  }

  async start(mac: string): Promise<ActiveRecording> {
    if (this.active.has(mac)) return this.active.get(mac)!.info
    const cam = this.registry.get(mac)
    if (!cam) throw new Error('Unknown camera.')
    const name = await this.streams.ensureStream(mac, 'hd')
    const startedAt = Date.now()
    const file = recordingPath(this.getRoot(), cam.displayName, startedAt, 'live')
    mkdirSync(dirname(file), { recursive: true })

    const controller = new AbortController()
    const res = await fetch(`${this.sidecar.baseUrl}/api/stream.mp4?src=${encodeURIComponent(name)}`, {
      headers: { authorization: this.sidecar.authHeader() },
      signal: controller.signal
    })
    if (!res.ok || !res.body) throw new Error(`Could not start recording (engine returned ${res.status}).`)

    const info: ActiveRecording = { mac, startedAt, bytes: 0 }
    this.active.set(mac, { controller, info, file })
    this.emit('changed', this.activeRecordings())

    const body = Readable.fromWeb(res.body as never)
    body.on('data', (chunk: Buffer) => (info.bytes += chunk.length))
    pipeline(body, createWriteStream(file))
      .catch((e) => {
        if (!controller.signal.aborted) log.warn(`recording of ${cam.displayName} stopped`, e)
      })
      .finally(() => {
        this.active.delete(mac)
        if (existsSync(file) && statSync(file).size === 0) rmSync(file, { force: true })
        this.emit('changed', this.activeRecordings())
        this.emit('saved')
      })
    log.info(`recording ${cam.displayName}`)
    return info
  }

  stop(mac: string): void {
    this.active.get(mac)?.controller.abort()
  }

  stopAll(): void {
    for (const a of this.active.values()) a.controller.abort()
  }

  // ---------- saved files ----------

  list(): LocalRecording[] {
    const root = this.getRoot()
    if (!existsSync(root)) return []
    const out: LocalRecording[] = []
    const byName = new Map(this.registry.list().map((c) => [c.displayName, c.mac]))
    const walk = (dir: string, depth: number) => {
      if (depth > 3) return
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name)
        if (entry.isDirectory()) walk(p, depth + 1)
        else if (entry.isFile() && entry.name.toLowerCase().endsWith('.mp4')) {
          const camFolder = relative(root, p).split(sep)[0]
          out.push(this.describe(root, p, byName.get(camFolder) ?? '', p.endsWith(' event.mp4') ? 'cloud-event' : 'live'))
        }
      }
    }
    walk(root, 0)
    return out.sort((a, b) => b.startedAt - a.startedAt)
  }

  resolveFile(id: string): string | null {
    const root = this.getRoot()
    const file = join(root, ...id.split('/').map(decodeURIComponent))
    return isInside(root, file) && existsSync(file) ? file : null
  }

  delete(id: string): boolean {
    const file = this.resolveFile(id)
    if (!file) return false
    rmSync(file, { force: true })
    return true
  }

  private describe(root: string, file: string, mac: string, source: LocalRecording['source']): LocalRecording {
    const st = statSync(file)
    const rel = relative(root, file).split(sep)
    return {
      id: rel.map(encodeURIComponent).join('/'),
      fileUrl: recordingUrl(root, file),
      fileName: basename(file),
      mac,
      cameraName: rel[0] ?? '',
      startedAt: st.birthtimeMs || st.mtimeMs,
      sizeBytes: st.size,
      source
    }
  }
}
