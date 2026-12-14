import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { autoFill, defaultLayout, fitSlots, gridGeometry, swapSlots } from '../src/shared/layouts'
import { redact, redactString, maskEmail } from '../src/main/util/redact'
import { backoffDelay } from '../src/main/streaming/backoff'
import { buildSidecarConfig } from '../src/main/streaming/sidecar'
import { actionAllowed, toEngineForm } from '../src/main/controls/controlService'
import { CredentialStore, type Encryptor } from '../src/main/auth/credentialStore'
import { isInside, recordingPath, safeName } from '../src/main/recordings/paths'
import { sanitizeLayout, sanitizeSettings, defaultSettings } from '../src/main/settings/settingsService'
import { toCamera } from '../src/main/cloud/mappers'

describe('layouts', () => {
  it('maps each layout to a grid', () => {
    expect(gridGeometry(1)).toEqual({ columns: 1, rows: 1, featured: false })
    expect(gridGeometry(2)).toEqual({ columns: 2, rows: 1, featured: false })
    expect(gridGeometry(4)).toEqual({ columns: 2, rows: 2, featured: false })
    expect(gridGeometry(8).featured).toBe(true)
    expect(gridGeometry(16)).toEqual({ columns: 4, rows: 4, featured: false })
  })
  it('8-camera layout fills 16 cells exactly (one 3x3 tile + seven singles)', () => {
    expect(9 + 7).toBe(gridGeometry(8).columns * gridGeometry(8).rows)
  })
  it('fits, fills and swaps slots', () => {
    expect(fitSlots(['a', 'b', 'c'], 2)).toEqual(['a', 'b'])
    expect(fitSlots(['a'], 4)).toEqual(['a', null, null, null])
    expect(autoFill(['b', null, null, null], ['a', 'b', 'c'])).toEqual(['b', 'a', 'c', null])
    expect(swapSlots(['a', 'b', null], 0, 2)).toEqual([null, 'b', 'a'])
    expect(swapSlots(['a'], 0, 5)).toEqual(['a'])
  })
  it('picks a default layout size for the camera count', () => {
    expect(defaultLayout(['a']).kind).toBe(1)
    expect(defaultLayout(['a', 'b', 'c']).kind).toBe(4)
    expect(defaultLayout(Array.from({ length: 9 }, (_, i) => `c${i}`)).kind).toBe(16)
  })
})

describe('redaction', () => {
  it('removes secrets from strings', () => {
    const s = redactString('dial wyze://192.168.1.2?uid=ABC&enr=SECRET&mac=AA failed; Authorization: Basic dXNlcjpwYXNz')
    expect(s).not.toContain('SECRET')
    expect(s).not.toContain('dXNlcjpwYXNz')
    expect(s).toContain('wyze://[redacted]')
  })
  it('removes secret fields from objects', () => {
    const out = redact({ access_token: 'T', nested: { password: 'p', enr: 'e', ok: 1 }, msg: '"refresh_token":"R"' }) as Record<string, unknown>
    expect(JSON.stringify(out)).not.toMatch(/"T"|"p"|"e"|"R"/)
    expect((out.nested as Record<string, unknown>).ok).toBe(1)
  })
  it('masks emails', () => {
    expect(maskEmail('someone@example.com')).toBe('s***@example.com')
  })
})

describe('streaming engine', () => {
  it('backs off exponentially with a cap', () => {
    expect([0, 1, 2, 3, 10].map((a) => backoffDelay(a))).toEqual([1000, 2000, 4000, 8000, 30000])
  })
  it('binds only to loopback and always requires auth', () => {
    const c = buildSidecarConfig({ apiPort: 1111, webrtcPort: 2222, username: 'u', password: 'p' }) as {
      api: Record<string, unknown>
      webrtc: Record<string, unknown>
    }
    expect(c.api.listen).toBe('127.0.0.1:1111')
    expect(c.api.local_auth).toBe(true)
    expect(c.webrtc.listen).toBe('127.0.0.1:2222')
    expect(c.webrtc.candidates).toEqual(['127.0.0.1:2222'])
  })
})

describe('controls', () => {
  const pan = toCamera({ mac: 'AA', nickname: 'P', product_model: 'HL_PAN3', product_type: 'Camera', conn_state: 1, enr: 'x', device_params: { ip: '1.2.3.4', p2p_id: 'p', dtls: 1 } })
  const v2 = toCamera({ mac: 'BB', nickname: 'V2', product_model: 'WYZEC1-JZ', product_type: 'Camera', conn_state: 1, enr: 'x', device_params: { ip: '1.2.3.5', p2p_id: 'p', dtls: 1 } })
  it('only allows supported actions', () => {
    expect(actionAllowed(pan, { action: 'ptz_move', pan: 1, tilt: 0 })).toBe(true)
    expect(actionAllowed(pan, { action: 'siren_on' })).toBe(true)
    expect(actionAllowed(v2, { action: 'ptz_move', pan: 1, tilt: 0 })).toBe(false)
    expect(actionAllowed(v2, { action: 'siren_on' })).toBe(false)
    expect(actionAllowed(v2, { action: 'night_vision_set', value: 3 })).toBe(true)
  })
  it('passes only numeric parameters to the engine', () => {
    expect(toEngineForm({ action: 'ptz_goto', vertical: 10.7, horizontal: 200 })).toEqual({ action: 'ptz_goto', vertical: 10, horizontal: 200 })
    expect(toEngineForm({ action: 'ptz_move', pan: 1, tilt: 0, evil: 'x' } as never)).toEqual({ action: 'ptz_move', pan: 1, tilt: 0 })
  })
})

describe('credential store', () => {
  const fake: Encryptor = {
    isAvailable: () => true,
    encrypt: (s) => Buffer.from(s).toString('base64').split('').reverse().join(''),
    decrypt: (s) => Buffer.from(s.split('').reverse().join(''), 'base64').toString()
  }
  it('never writes secrets in plain text', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'wdm-')), 'account.json')
    const store = new CredentialStore(file, fake)
    store.save({ email: 'me@example.com', keyId: 'KEYID-123', apiKey: 'APIKEY-SECRET', passwordHash: 'HASHVALUE' })
    const raw = readFileSync(file, 'utf8')
    for (const secret of ['me@example.com', 'KEYID-123', 'APIKEY-SECRET', 'HASHVALUE']) expect(raw).not.toContain(secret)
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(store.load()?.apiKey).toBe('APIKEY-SECRET')
    store.clear()
    expect(store.load()).toBeNull()
  })
  it('refuses to persist without OS encryption', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'wdm-')), 'account.json')
    const store = new CredentialStore(file, { ...fake, isAvailable: () => false })
    expect(store.save({ email: 'a', keyId: 'b', apiKey: 'c' })).toBe(false)
    expect(store.load()).toBeNull()
  })
})

describe('recordings paths', () => {
  it('organises by camera and date', () => {
    const ts = new Date(2026, 11, 14, 9, 5, 7).getTime()
    const p = recordingPath('/rec', 'Front Door', ts, 'live')
    expect(p.replace(/\\/g, '/')).toMatch(/\/rec\/Front Door\/2026-12-14\/Front Door 090507 live\.mp4$/)
  })
  it('sanitises camera names', () => {
    expect(safeName('Garage/../../etc')).not.toContain('/')
    expect(safeName('Kid’s room #2')).toBe('Kid_s room _2')
    expect(safeName('')).toBe('Camera')
  })
  it('blocks path traversal', () => {
    expect(isInside('/rec', '/rec/a/b.mp4')).toBe(true)
    expect(isInside('/rec', '/rec/../etc/passwd')).toBe(false)
    expect(isInside('/rec', '/rec')).toBe(false)
    expect(isInside('/rec', '/other/x.mp4')).toBe(false)
  })
})

describe('settings validation', () => {
  const base = defaultSettings('/rec')
  it('clamps and ignores invalid values', () => {
    const s = sanitizeSettings(base, { pollIntervalSec: 1, volume: 7, defaultQuality: 'ultra' as never, startMuted: 'yes' as never })
    expect(s.pollIntervalSec).toBe(20)
    expect(s.volume).toBe(1)
    expect(s.defaultQuality).toBe('hd')
    expect(s.startMuted).toBe(true)
  })
  it('normalises layouts', () => {
    const l = sanitizeLayout({ id: 'x', name: 'n', kind: 3 as never, slots: ['a', 5 as never] })
    expect(l.kind).toBe(4)
    expect(l.slots).toEqual(['a', null, null, null])
  })
})
