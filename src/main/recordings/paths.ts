import { isAbsolute, relative, resolve, sep } from 'node:path'

export function safeName(name: string): string {
  const cleaned = name.replace(/[^\p{L}\p{N} _.-]/gu, '_').replace(/\s+/g, ' ').trim()
  return (cleaned || 'Camera').slice(0, 60)
}

const pad = (n: number) => String(n).padStart(2, '0')

export function dateFolder(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function timeStamp(ts: number): string {
  const d = new Date(ts)
  return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

/** <root>/<Camera>/<YYYY-MM-DD>/<Camera> <HHMMSS> <suffix>.mp4 — organised by camera and date. */
export function recordingPath(root: string, cameraName: string, ts: number, suffix: 'live' | 'event'): string {
  const cam = safeName(cameraName)
  return resolve(root, cam, dateFolder(ts), `${cam} ${timeStamp(ts)} ${suffix}.mp4`)
}

/** True when target is inside root (prevents path traversal via the custom protocol). */
export function isInside(root: string, target: string): boolean {
  const rel = relative(resolve(root), resolve(target))
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel) && !rel.split(sep).includes('..')
}
