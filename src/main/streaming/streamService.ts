import type { StreamEndpoint, StreamQuality } from '@shared/types'
import type { CameraRegistry } from '../cameras/cameraRegistry'
import { buildWyzeStreamUrl, streamName } from '../cloud/mappers'
import type { Sidecar } from './sidecar'
import { createLogger } from '../util/logger'

const log = createLogger('streams')

export class StreamUnavailableError extends Error {}

/**
 * Registers cameras with the streaming engine on demand and hands the renderer
 * a WebSocket URL to play. Camera keys are sent to the engine over loopback and
 * held only in its memory.
 */
export class StreamService {
  /** stream name -> source URL currently registered in the engine */
  private registered = new Map<string, string>()

  constructor(
    private sidecar: Sidecar,
    private registry: CameraRegistry
  ) {
    sidecar.on('ready', () => void this.reregisterAll())
    registry.on('changed', () => void this.syncChangedSources())
  }

  async endpoint(mac: string, quality: StreamQuality): Promise<StreamEndpoint> {
    const cam = this.registry.get(mac)
    if (!cam) throw new StreamUnavailableError('Unknown camera.')
    if (!cam.capabilities.liveNative) throw new StreamUnavailableError(cam.supportNote ?? 'Live video is not available for this camera.')
    if (!this.sidecar.isRunning()) throw new StreamUnavailableError(this.sidecar.status.message ?? 'The streaming engine is not running.')
    const secrets = this.registry.streamSecrets(mac)
    if (!secrets) throw new StreamUnavailableError('Wyze did not provide local connection details for this camera. Try Refresh.')

    const name = streamName(mac, quality)
    const src = buildWyzeStreamUrl(secrets, quality)
    if (this.registered.get(name) !== src) await this.register(name, src)
    return { wsUrl: `${this.sidecar.wsBase}/api/ws?src=${encodeURIComponent(name)}`, streamName: name, quality }
  }

  /** Engine name of an already-registered stream (used by the recorder and controls). */
  async ensureStream(mac: string, quality: StreamQuality): Promise<string> {
    return (await this.endpoint(mac, quality)).streamName
  }

  private async register(name: string, src: string) {
    await this.sidecar.post('/api/wyzectl/streams', { name, src })
    this.registered.set(name, src)
    log.info(`registered stream ${name}`)
  }

  private async reregisterAll() {
    const entries = [...this.registered.entries()]
    this.registered.clear()
    for (const [name, src] of entries) {
      try {
        await this.register(name, src)
      } catch (e) {
        log.warn(`re-register ${name} failed`, e)
      }
    }
  }

  /** Camera IPs can change (DHCP). Re-register any stream whose source changed. */
  private async syncChangedSources() {
    if (!this.sidecar.isRunning()) return
    for (const cam of this.registry.list()) {
      const secrets = this.registry.streamSecrets(cam.mac)
      if (!secrets) continue
      for (const q of ['hd', 'sd'] as const) {
        const name = streamName(cam.mac, q)
        const current = this.registered.get(name)
        const src = buildWyzeStreamUrl(secrets, q)
        if (current && current !== src) {
          try {
            await this.register(name, src)
          } catch (e) {
            log.warn(`update ${name} failed`, e)
          }
        }
      }
    }
  }

  clear() {
    this.registered.clear()
  }
}
