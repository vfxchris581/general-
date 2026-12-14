import type { Camera, EventKind, WyzeEvent } from '@shared/types'
import { deriveCapabilities, modelInfo } from '@shared/models'
import type { RawDevice, RawEvent } from './wyzeClient'

/** Secrets needed to open a local stream. Kept in memory only, never persisted or sent to the UI. */
export interface StreamSecrets {
  mac: string
  model: string
  ip: string
  p2pId: string
  enr: string
  dtls: boolean
}

export interface LocalCameraPrefs {
  alias?: string
  hidden?: boolean
  notifications?: boolean
}

export function toStreamSecrets(d: RawDevice): StreamSecrets | null {
  const p = d.device_params ?? {}
  if (!p.ip || !p.p2p_id || !d.enr) return null
  return { mac: d.mac, model: d.product_model, ip: p.ip, p2pId: p.p2p_id, enr: d.enr, dtls: p.dtls === 1 }
}

export function toCamera(d: RawDevice, prefs: LocalCameraPrefs = {}, now = Date.now()): Camera {
  const secrets = toStreamSecrets(d)
  const online = d.conn_state === 1
  const dtls = d.device_params?.dtls === 1
  const derived = deriveCapabilities({ model: d.product_model, dtls, hasLocalStreamInfo: secrets !== null, online })
  const nickname = d.nickname || modelInfo(d.product_model).name
  return {
    mac: d.mac,
    nickname,
    displayName: prefs.alias?.trim() || nickname,
    model: d.product_model,
    modelName: modelInfo(d.product_model).name,
    firmware: d.firmware_ver ?? '',
    online,
    protocol: derived.protocol,
    dtls,
    hasLocalStreamInfo: secrets !== null,
    battery: derived.battery,
    capabilities: derived.capabilities,
    supportNote: derived.supportNote,
    thumbnailUrl: safeHttpsUrl(d.device_params?.camera_thumbnails?.thumbnails_url),
    hidden: prefs.hidden === true,
    notificationsEnabled: prefs.notifications !== false,
    lastSeen: now
  }
}

/** Only allow https URLs into the renderer (thumbnails, event media). */
export function safeHttpsUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined
  try {
    const u = new URL(url)
    return u.protocol === 'https:' ? u.toString() : undefined
  } catch {
    return undefined
  }
}

const TAG_KINDS: Record<string, EventKind> = { '101': 'person', '102': 'vehicle', '103': 'pet', '104': 'package' }
const VALUE_KINDS: Record<string, EventKind> = {
  '1': 'motion',
  '6': 'motion',
  '7': 'motion',
  '13': 'motion',
  '2': 'sound',
  '4': 'smoke',
  '5': 'co'
}

export function toEvent(e: RawEvent, cameraName: (mac: string) => string): WyzeEvent | null {
  if (!e.event_id || !e.device_mac) return null
  const tags = (e.tag_list ?? []).map(String)
  const kind = tags.map((t) => TAG_KINDS[t]).find(Boolean) ?? VALUE_KINDS[String(e.event_value ?? '')] ?? 'other'
  const files = e.file_list ?? []
  const image = files.find((f) => String(f.type) === '1')
  const video = files.find((f) => String(f.type) === '2')
  const ts = Number(e.event_ts)
  return {
    id: e.event_id,
    mac: e.device_mac,
    cameraName: cameraName(e.device_mac),
    timestamp: Number.isFinite(ts) ? ts : 0,
    kind,
    tags: tags.map((t) => TAG_KINDS[t]).filter((t): t is EventKind => Boolean(t)),
    thumbnailUrl: safeHttpsUrl(image?.url),
    videoUrl: safeHttpsUrl(video?.url)
  }
}

/** Builds the go2rtc wyze:// source URL (same format as go2rtc's own Wyze module). */
export function buildWyzeStreamUrl(s: StreamSecrets, quality: 'hd' | 'sd'): string {
  const q = new URLSearchParams({ uid: s.p2pId, enr: s.enr, mac: s.mac, model: s.model, subtype: quality })
  if (s.dtls) q.set('dtls', 'true')
  return `wyze://${s.ip}?${q.toString()}`
}

export function streamName(mac: string, quality: 'hd' | 'sd'): string {
  return `cam_${mac.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}_${quality}`
}
