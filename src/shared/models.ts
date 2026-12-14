import type { CameraCapabilities, StreamProtocol } from './types'

/**
 * Known Wyze camera models. Protocol and feature data comes from the go2rtc
 * Wyze compatibility table, docker-wyze-bridge and Wyze's support articles
 * (see docs/WYZE_INTEGRATION.md). Anything not listed is treated
 * conservatively and only gets features the cloud data proves it has.
 */
export interface ModelInfo {
  name: string
  protocol: StreamProtocol
  ptz?: boolean
  ptzPresets?: boolean
  siren?: boolean
  battery?: boolean
  twoWayAudio?: boolean
  /** Officially listed for live streaming in Wyze Web View. */
  webViewLive?: boolean
}

export const MODELS: Record<string, ModelInfo> = {
  WYZEC1: { name: 'Wyze Cam v1', protocol: 'tutk', twoWayAudio: false },
  'WYZEC1-JZ': { name: 'Wyze Cam v2', protocol: 'tutk', twoWayAudio: true, webViewLive: true },
  WYZE_CAKP2JFUS: { name: 'Wyze Cam v3', protocol: 'tutk', siren: true, twoWayAudio: true, webViewLive: true },
  HL_CAM3P: { name: 'Wyze Cam v3 Pro', protocol: 'tutk', siren: true, twoWayAudio: true, webViewLive: true },
  HL_CAM4: { name: 'Wyze Cam v4', protocol: 'tutk', siren: true, twoWayAudio: true, webViewLive: true },
  WYZECP1_JEF: { name: 'Wyze Cam Pan v1', protocol: 'tutk', ptz: true, twoWayAudio: true, webViewLive: true },
  HL_PANP: { name: 'Wyze Cam Pan v2', protocol: 'tutk', ptz: true, ptzPresets: true, siren: true, twoWayAudio: true, webViewLive: true },
  HL_PAN3: { name: 'Wyze Cam Pan v3', protocol: 'tutk', ptz: true, ptzPresets: true, siren: true, twoWayAudio: true, webViewLive: true },
  WVOD1: { name: 'Wyze Cam Outdoor v1', protocol: 'tutk', battery: true, twoWayAudio: true },
  HL_WCO2: { name: 'Wyze Cam Outdoor v2', protocol: 'tutk', battery: true, siren: true, twoWayAudio: true },
  WYZEDB3: { name: 'Wyze Video Doorbell v1', protocol: 'tutk', twoWayAudio: true },
  HL_DB2: { name: 'Wyze Video Doorbell v2', protocol: 'tutk', twoWayAudio: true },
  HL_CFL2: { name: 'Wyze Cam Floodlight v2', protocol: 'tutk', siren: true, twoWayAudio: true },
  GW_GC1: { name: 'Wyze Cam OG', protocol: 'gwell', twoWayAudio: true, webViewLive: true },
  GW_GC2: { name: 'Wyze Cam OG Telephoto 3x', protocol: 'gwell', twoWayAudio: true, webViewLive: true },
  GW_BE1: { name: 'Wyze Video Doorbell Pro', protocol: 'gwell', battery: true },
  AN_RSCW: { name: 'Wyze Battery Cam Pro', protocol: 'unknown', battery: true }
}

export function modelInfo(model: string): ModelInfo {
  const known = MODELS[model]
  if (known) return known
  if (model.startsWith('GW_')) return { name: `Wyze camera (${model})`, protocol: 'gwell' }
  return { name: `Wyze camera (${model || 'unknown model'})`, protocol: 'unknown' }
}

export interface CapabilityInput {
  model: string
  dtls: boolean
  hasLocalStreamInfo: boolean
  online: boolean
}

export function deriveCapabilities(input: CapabilityInput): {
  capabilities: CameraCapabilities
  protocol: StreamProtocol
  battery: boolean
  supportNote?: string
} {
  const info = modelInfo(input.model)
  // go2rtc only builds a local P2P stream when the cloud gives us an IP + p2p id;
  // Gwell cameras never return those, which is how we recognise unknown Gwell models too.
  const protocol: StreamProtocol =
    info.protocol === 'unknown' && input.hasLocalStreamInfo ? 'tutk' : info.protocol
  const native = protocol === 'tutk' && input.dtls && input.hasLocalStreamInfo && !info.battery

  let supportNote: string | undefined
  if (!native) {
    if (info.battery) {
      supportNote =
        'Battery cameras sleep to save power, and neither the streaming engine nor Wyze Web View offers live video for them. Event clips are still available under Recordings.'
    } else if (protocol === 'gwell') {
      supportNote =
        'This model uses the Gwell protocol, which the streaming engine does not support yet. Use “Open in Wyze Web View” for live video (Wyze subscription rules apply).'
    } else if (protocol === 'tutk' && !input.dtls) {
      supportNote =
        'This camera’s firmware does not use DTLS encryption, which the streaming engine requires. Update the camera firmware in the Wyze app, then refresh. Until then, use Wyze Web View.'
    } else if (!input.hasLocalStreamInfo) {
      supportNote =
        'Wyze did not return local connection details for this camera, so direct streaming is unavailable. Wyze Web View may work instead.'
    }
  }

  const capabilities: CameraCapabilities = {
    liveNative: native,
    webView: !info.battery,
    audio: native,
    twoWayAudio: native && info.twoWayAudio === true,
    qualitySwitch: native,
    ptz: native && info.ptz === true,
    ptzPresets: native && info.ptzPresets === true,
    panCruise: native && info.ptz === true,
    motionTracking: native && info.ptz === true,
    nightVision: native,
    motionDetection: native,
    siren: info.siren === true,
    restart: !info.battery
  }

  return { capabilities, protocol, battery: info.battery === true, supportNote }
}
