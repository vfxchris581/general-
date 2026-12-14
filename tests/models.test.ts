import { describe, expect, it } from 'vitest'
import { deriveCapabilities } from '../src/shared/models'
import { buildWyzeStreamUrl, streamName, toCamera, toEvent, toStreamSecrets, safeHttpsUrl } from '../src/main/cloud/mappers'
import type { RawDevice } from '../src/main/cloud/wyzeClient'

const pan3: RawDevice = {
  mac: 'D03F27AABBCC',
  nickname: 'Garage',
  product_model: 'HL_PAN3',
  product_type: 'Camera',
  firmware_ver: '4.50.4.9222',
  conn_state: 1,
  enr: 'ENRKEY1234567890ENRKEY1234567890',
  device_params: { p2p_id: 'P2PID0123456789ABCD', ip: '192.168.1.40', dtls: 1, camera_thumbnails: { thumbnails_url: 'https://wyze.example/t.jpg' } }
}

describe('capabilities', () => {
  it('gives a DTLS Pan v3 native video and pan/tilt', () => {
    const { capabilities, protocol, supportNote } = deriveCapabilities({ model: 'HL_PAN3', dtls: true, hasLocalStreamInfo: true, online: true })
    expect(protocol).toBe('tutk')
    expect(supportNote).toBeUndefined()
    expect(capabilities).toMatchObject({ liveNative: true, ptz: true, ptzPresets: true, siren: true, nightVision: true, twoWayAudio: true })
  })
  it('gives Pan v1 pan/tilt but no siren or saved positions', () => {
    const { capabilities } = deriveCapabilities({ model: 'WYZECP1_JEF', dtls: true, hasLocalStreamInfo: true, online: true })
    expect(capabilities.ptz).toBe(true)
    expect(capabilities.ptzPresets).toBe(false)
    expect(capabilities.siren).toBe(false)
  })
  it('explains non-DTLS firmware', () => {
    const r = deriveCapabilities({ model: 'WYZECP1_JEF', dtls: false, hasLocalStreamInfo: true, online: true })
    expect(r.capabilities.liveNative).toBe(false)
    expect(r.capabilities.ptz).toBe(false)
    expect(r.supportNote).toMatch(/DTLS/)
    expect(r.capabilities.webView).toBe(true)
  })
  it('routes Gwell cameras to Web View', () => {
    const r = deriveCapabilities({ model: 'GW_GC1', dtls: false, hasLocalStreamInfo: false, online: true })
    expect(r.protocol).toBe('gwell')
    expect(r.capabilities.liveNative).toBe(false)
    expect(r.supportNote).toMatch(/Gwell/)
  })
  it('never streams battery cameras', () => {
    const r = deriveCapabilities({ model: 'WVOD1', dtls: true, hasLocalStreamInfo: true, online: true })
    expect(r.capabilities.liveNative).toBe(false)
    expect(r.capabilities.webView).toBe(false)
    expect(r.battery).toBe(true)
  })
  it('treats unknown models with local info as TUTK but without model-specific extras', () => {
    const r = deriveCapabilities({ model: 'HL_NEW9', dtls: true, hasLocalStreamInfo: true, online: true })
    expect(r.capabilities.liveNative).toBe(true)
    expect(r.capabilities.ptz).toBe(false)
    expect(r.capabilities.siren).toBe(false)
  })
})

describe('mappers', () => {
  it('maps a device to a camera with a local alias', () => {
    const cam = toCamera(pan3, { alias: 'Driveway', notifications: false }, 5)
    expect(cam).toMatchObject({
      mac: pan3.mac,
      nickname: 'Garage',
      displayName: 'Driveway',
      modelName: 'Wyze Cam Pan v3',
      online: true,
      dtls: true,
      hasLocalStreamInfo: true,
      notificationsEnabled: false,
      hidden: false,
      lastSeen: 5
    })
    // secrets never end up on the camera object sent to the UI
    expect(JSON.stringify(cam)).not.toContain(pan3.enr!)
    expect(JSON.stringify(cam)).not.toContain('P2PID0123456789ABCD')
  })
  it('builds the same wyze:// URL format as go2rtc', () => {
    const url = buildWyzeStreamUrl(toStreamSecrets(pan3)!, 'sd')
    const u = new URL(url.replace('wyze://', 'http://'))
    expect(u.host).toBe('192.168.1.40')
    expect(u.searchParams.get('uid')).toBe('P2PID0123456789ABCD')
    expect(u.searchParams.get('enr')).toBe(pan3.enr)
    expect(u.searchParams.get('model')).toBe('HL_PAN3')
    expect(u.searchParams.get('subtype')).toBe('sd')
    expect(u.searchParams.get('dtls')).toBe('true')
  })
  it('returns no secrets when the cloud omits local details', () => {
    expect(toStreamSecrets({ ...pan3, device_params: {} })).toBeNull()
  })
  it('makes safe stream names', () => {
    expect(streamName('d0:3f:27', 'hd')).toBe('cam_D03F27_hd')
  })
  it('maps events with tags and media', () => {
    const ev = toEvent(
      {
        event_id: 'E1',
        device_mac: 'AA',
        event_ts: 1700000000000,
        event_value: '1',
        tag_list: [101],
        file_list: [
          { type: 1, url: 'https://cdn.example/a.jpg' },
          { type: 2, url: 'https://cdn.example/a.mp4' }
        ]
      },
      () => 'Garage'
    )
    expect(ev).toMatchObject({ id: 'E1', kind: 'person', cameraName: 'Garage', thumbnailUrl: 'https://cdn.example/a.jpg', videoUrl: 'https://cdn.example/a.mp4' })
    expect(toEvent({ event_id: 'E2', device_mac: 'AA', event_value: '2' }, () => 'x')?.kind).toBe('sound')
    expect(toEvent({}, () => 'x')).toBeNull()
  })
  it('rejects non-https media URLs', () => {
    expect(safeHttpsUrl('http://insecure/x.jpg')).toBeUndefined()
    expect(safeHttpsUrl('javascript:alert(1)')).toBeUndefined()
    expect(safeHttpsUrl('https://ok/x.jpg')).toBe('https://ok/x.jpg')
  })
})
