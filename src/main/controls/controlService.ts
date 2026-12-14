import type { Camera, ControlAction, ControlResult } from '@shared/types'
import type { CameraRegistry } from '../cameras/cameraRegistry'
import type { WyzeClient } from '../cloud/wyzeClient'
import type { Sidecar } from '../streaming/sidecar'
import type { StreamService } from '../streaming/streamService'
import { createLogger } from '../util/logger'

const log = createLogger('controls')

/** Which capability each action needs. Requests for unsupported actions are refused. */
export function actionAllowed(cam: Camera, a: ControlAction): boolean {
  const c = cam.capabilities
  switch (a.action) {
    case 'ptz_move':
    case 'ptz_reset':
      return c.ptz
    case 'ptz_goto':
    case 'ptz_position':
      return c.ptzPresets
    case 'cruise_get':
    case 'cruise_set':
      return c.panCruise
    case 'motion_tracking_get':
    case 'motion_tracking_set':
      return c.motionTracking
    case 'night_vision_get':
    case 'night_vision_set':
      return c.nightVision
    case 'motion_alarm_get':
    case 'motion_alarm_set':
      return c.motionDetection
    case 'siren_on':
    case 'siren_off':
      return c.siren
    case 'restart':
      return c.restart
  }
}

/** Converts a validated action into the engine's form fields. */
export function toEngineForm(a: ControlAction): Record<string, string | number> {
  const { action, ...rest } = a as { action: string } & Record<string, number>
  const form: Record<string, string | number> = { action }
  for (const [k, v] of Object.entries(rest)) {
    if (typeof v === 'number' && Number.isFinite(v)) form[k] = Math.trunc(v)
  }
  return form
}

const CLOUD_ACTIONS = new Set(['siren_on', 'siren_off', 'restart'])

/**
 * Camera controls. Siren and restart go through the Wyze cloud (run_action);
 * pan/tilt and camera settings go directly to the camera over the local P2P
 * session in the streaming engine.
 */
export class ControlService {
  constructor(
    private registry: CameraRegistry,
    private client: WyzeClient,
    private sidecar: Sidecar,
    private streams: StreamService
  ) {}

  async run(mac: string, a: ControlAction): Promise<ControlResult> {
    const cam = this.registry.get(mac)
    if (!cam) return { ok: false, error: 'Unknown camera.' }
    if (!actionAllowed(cam, a)) return { ok: false, error: `${cam.modelName} does not support this control.` }
    if (!cam.online && a.action !== 'restart') return { ok: false, error: `${cam.displayName} is offline.` }

    try {
      if (CLOUD_ACTIONS.has(a.action)) {
        await this.client.runAction(cam.mac, cam.model, a.action === 'restart' ? 'restart' : a.action)
        log.info(`cloud action ${a.action} sent to ${cam.displayName}`)
        return { ok: true }
      }
      const name = await this.streams.ensureStream(mac, 'sd')
      const res = (await this.sidecar.post('/api/wyzectl/command', { name, ...toEngineForm(a) })) as ControlResult
      if (!res || typeof res !== 'object') return { ok: false, error: 'Unexpected response from streaming engine.' }
      if (!res.ok) log.warn(`${a.action} failed on ${cam.displayName}`, { error: res.error })
      return res
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      log.warn(`${a.action} failed`, e)
      return { ok: false, error }
    }
  }
}
