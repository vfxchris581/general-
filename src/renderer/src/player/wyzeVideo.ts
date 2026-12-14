import { VideoRTC } from '../vendor/video-rtc.js'

export type PlayerPhase = 'connecting' | 'streaming' | 'error'

/**
 * go2rtc's <video-rtc> element tuned for local monitoring:
 * WebRTC first (lowest latency) with MSE fallback, no public STUN servers
 * (the engine is on loopback), fast reconnects, and keeps playing when the
 * window is in the background.
 */
class WyzeVideoElement extends (VideoRTC as unknown as typeof HTMLElement) {
  [key: string]: unknown

  constructor() {
    super()
    const self = this as unknown as Record<string, unknown>
    self.mode = 'webrtc,mse'
    self.media = 'video,audio'
    self.background = true
    self.visibilityCheck = false
    self.RECONNECT_TIMEOUT = 3000
    self.DISCONNECT_TIMEOUT = 1000
    self.pcConfig = { bundlePolicy: 'max-bundle', iceServers: [], sdpSemantics: 'unified-plan' }
  }

  private emitPhase(phase: PlayerPhase, detail?: string) {
    this.dispatchEvent(new CustomEvent('phase', { detail: { phase, message: detail } }))
  }

  oninit() {
    ;(VideoRTC.prototype as unknown as { oninit: () => void }).oninit.call(this)
    const video = this.video as HTMLVideoElement
    video.controls = false
    video.style.objectFit = 'contain'
    video.style.background = '#000'
    video.addEventListener('playing', () => this.emitPhase('streaming'))
    video.addEventListener('waiting', () => this.emitPhase('connecting'))
  }

  onconnect() {
    const r = (VideoRTC.prototype as unknown as { onconnect: () => boolean }).onconnect.call(this)
    this.emitPhase('connecting')
    return r
  }

  onopen() {
    const r = (VideoRTC.prototype as unknown as { onopen: () => unknown }).onopen.call(this)
    const handlers = this.onmessage as Record<string, (m: { type: string; value: string }) => void>
    handlers['wyze-ui'] = (msg) => {
      if (msg.type === 'error' && !String(msg.value).startsWith('webrtc')) this.emitPhase('error', msg.value)
    }
    return r
  }

}

// `onclose` clashes with HTMLElement's event-handler property in TypeScript, so
// VideoRTC's WebSocket-close hook is wrapped here instead of in the class body.
const baseOnClose = (VideoRTC.prototype as unknown as { onclose: () => boolean }).onclose
Object.defineProperty(WyzeVideoElement.prototype, 'onclose', {
  configurable: true,
  writable: true,
  value: function (this: WyzeVideoElement) {
    const r = baseOnClose.call(this)
    this.dispatchEvent(new CustomEvent('phase', { detail: { phase: 'connecting' } }))
    return r
  }
})

export function defineWyzeVideo() {
  if (!customElements.get('wyze-video')) customElements.define('wyze-video', WyzeVideoElement as unknown as CustomElementConstructor)
}

export interface WyzeVideo extends HTMLElement {
  src: string
  media: string
  video: HTMLVideoElement | null
  ondisconnect: () => void
}
