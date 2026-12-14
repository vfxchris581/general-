import { describe, expect, it } from 'vitest'
import { hashPassword, signV4, sortedJson } from '../src/main/cloud/crypto'
import { AccessTokenError, RateLimitError, WyzeApiError, WyzeClient, parseResponse, type FetchFn } from '../src/main/cloud/wyzeClient'

type Call = { url: string; init: RequestInit; body: Record<string, unknown> | null }

function mockFetch(responses: ((call: Call) => { status?: number; body: unknown; headers?: Record<string, string> })[]) {
  const calls: Call[] = []
  const fn: FetchFn = async (url, init) => {
    let body: Record<string, unknown> | null = null
    try {
      body = JSON.parse(String(init.body))
    } catch {
      body = null
    }
    const call = { url, init, body }
    calls.push(call)
    const next = responses.shift()
    if (!next) throw new Error(`unexpected request ${url}`)
    const r = next(call)
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: r.headers })
  }
  return { fn, calls }
}

describe('crypto', () => {
  it('hashes the password with MD5 three times', () => {
    // md5(md5(md5("password"))), checked against Python hashlib
    expect(hashPassword('password')).toBe('5a22e6c339c96c9c0513a46e44c39683')
    expect(hashPassword('  password  ')).toBe(hashPassword('password'))
  })
  it('passes through pre-hashed values', () => {
    expect(hashPassword('md5:abc123')).toBe('abc123')
    expect(hashPassword('hashed:abc123')).toBe('abc123')
  })
  it('sorts keys recursively without whitespace', () => {
    expect(sortedJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: 'x' } })).toBe('{"a":{"c":"x","d":[2,{"y":2,"z":1}]},"b":1}')
  })
  it('signs v4 payloads deterministically', () => {
    const a = signV4('secret', 'token', '{"a":1}')
    expect(a).toMatch(/^[0-9a-f]{32}$/)
    expect(signV4('secret', 'token', '{"a":1}')).toBe(a)
    expect(signV4('secret', 'token2', '{"a":1}')).not.toBe(a)
  })
})

describe('parseResponse', () => {
  const h = (o: Record<string, string> = {}) => new Headers(o)
  it('returns data on success', () => {
    expect(parseResponse('x', 200, h(), { code: '1', data: { ok: true } })).toEqual({ ok: true })
  })
  it('returns the body when there is no data envelope', () => {
    expect(parseResponse('x', 200, h(), { access_token: 't' })).toEqual({ access_token: 't' })
  })
  it('maps 2001 to AccessTokenError', () => {
    expect(() => parseResponse('x', 200, h(), { code: '2001', msg: 'expired' })).toThrow(AccessTokenError)
  })
  it('throws WyzeApiError for other codes', () => {
    expect(() => parseResponse('x', 200, h(), { code: '1000', msg: 'bad' })).toThrow(WyzeApiError)
    expect(() => parseResponse('x', 400, h(), { errorCode: 1003, description: 'bad key' })).toThrow(/bad key/)
  })
  it('detects an exhausted rate limit', () => {
    expect(() => parseResponse('x', 200, h({ 'X-RateLimit-Remaining': '2' }), { code: '1' })).toThrow(RateLimitError)
  })
})

describe('WyzeClient', () => {
  it('logs in with the developer API key headers and hashed password', async () => {
    const { fn, calls } = mockFetch([() => ({ body: { access_token: 'AT', refresh_token: 'RT', user_id: 'U' } })])
    const c = new WyzeClient(fn)
    const r = await c.login('me@example.com ', 'password', 'KEYID', 'APIKEY', 'phone')
    expect(r).toEqual({ kind: 'ok', session: { accessToken: 'AT', refreshToken: 'RT', userId: 'U', phoneId: 'phone' } })
    expect(calls[0].url).toBe('https://auth-prod.api.wyze.com/api/user/login')
    const headers = calls[0].init.headers as Record<string, string>
    expect(headers.keyid).toBe('KEYID')
    expect(headers.apikey).toBe('APIKEY')
    expect(calls[0].body).toEqual({ email: 'me@example.com', password: hashPassword('password') })
  })

  it('reports MFA challenges', async () => {
    const { fn } = mockFetch([
      () => ({
        body: {
          access_token: '',
          mfa_options: ['TotpVerificationCode', 'PrimaryPhone'],
          mfa_details: { totp_apps: [{ app_id: 'APP1' }] },
          sms_session_id: 'SMS1',
          user_id: 'U1'
        }
      })
    ])
    const r = await new WyzeClient(fn).login('a@b.c', 'pw', 'k', 'a')
    expect(r.kind).toBe('mfa')
    if (r.kind === 'mfa') expect(r.challenge).toEqual({ methods: ['totp', 'sms'], totpVerificationId: 'APP1', smsSessionId: 'SMS1', userId: 'U1' })
  })

  it('sends the MFA verification payload', async () => {
    const { fn, calls } = mockFetch([() => ({ body: { access_token: 'AT', refresh_token: 'RT', user_id: 'U' } })])
    await new WyzeClient(fn).verifyMfa('a@b.c', 'md5:HASH', 'k', 'a', 'totp', 'APP1', ' 123456 ')
    expect(calls[0].body).toEqual({ email: 'a@b.c', password: 'HASH', mfa_type: 'TotpVerificationCode', verification_id: 'APP1', verification_code: '123456' })
  })

  it('lists only cameras from the home page object list', async () => {
    const { fn, calls } = mockFetch([
      () => ({
        body: {
          code: '1',
          data: {
            device_list: [
              { mac: 'AA', nickname: 'Pan', product_model: 'HL_PAN3', product_type: 'Camera' },
              { mac: 'BB', nickname: 'Plug', product_model: 'WLPP1', product_type: 'Plug' }
            ]
          }
        }
      })
    ])
    const c = new WyzeClient(fn)
    c.session = { accessToken: 'AT', refreshToken: 'RT', userId: 'U', phoneId: 'P' }
    const devices = await c.getDevices()
    expect(devices.map((d) => d.mac)).toEqual(['AA'])
    expect(calls[0].url).toBe('https://api.wyzecam.com/app/v2/home_page/get_object_list')
    expect(calls[0].body?.access_token).toBe('AT')
  })

  it('refreshes an expired token once and retries', async () => {
    const { fn, calls } = mockFetch([
      () => ({ body: { code: '2001', msg: 'expired' } }),
      () => ({ body: { code: '1', data: { access_token: 'AT2', refresh_token: 'RT2' } } }),
      () => ({ body: { code: '1', data: { device_list: [] } } })
    ])
    const c = new WyzeClient(fn)
    const seen: string[] = []
    c.onSessionChanged = (s) => seen.push(s.accessToken)
    c.session = { accessToken: 'AT', refreshToken: 'RT', userId: 'U', phoneId: 'P' }
    await c.getDevices()
    expect(calls[1].url).toBe('https://api.wyzecam.com/app/user/refresh_token')
    expect(calls[1].body?.refresh_token).toBe('RT')
    expect(calls[2].body?.access_token).toBe('AT2')
    expect(seen).toEqual(['AT2'])
  })

  it('signs event list requests', async () => {
    const { fn, calls } = mockFetch([() => ({ body: { code: '1', data: { event_list: [{ event_id: 'E1' }] } } })])
    const c = new WyzeClient(fn)
    c.session = { accessToken: 'AT', refreshToken: 'RT', userId: 'U', phoneId: 'P' }
    const events = await c.getEvents({ macs: ['AA', 'AA'], begin: 1000, end: 2000, count: 50 })
    expect(events).toHaveLength(1)
    const headers = calls[0].init.headers as Record<string, string>
    expect(headers.signature2).toBe(signV4('wyze_app_secret_key_132', 'AT', String(calls[0].init.body)))
    expect(calls[0].body?.count).toBe(20)
    expect(calls[0].body?.device_id_list).toEqual(['AA'])
  })

  it('sends run_action with the camera model as provider', async () => {
    const { fn, calls } = mockFetch([() => ({ body: { code: '1', data: {} } })])
    const c = new WyzeClient(fn)
    c.session = { accessToken: 'AT', refreshToken: 'RT', userId: 'U', phoneId: 'P' }
    await c.runAction('AA', 'HL_PAN3', 'siren_on')
    expect(calls[0].body).toMatchObject({ action_key: 'siren_on', instance_id: 'AA', provider_key: 'HL_PAN3' })
  })
})
