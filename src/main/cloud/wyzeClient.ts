import { hashPassword, newPhoneId, signV4, sortedJson } from './crypto'

/**
 * Client for the Wyze cloud.
 *
 * Officially documented by Wyze: the developer API key flow (keyid/apikey
 * headers on auth-prod.api.wyze.com/api/user/login) and token refresh.
 * Everything else (device list, events, run_action) uses the same endpoints as
 * the Wyze app; Wyze publishes no reference for them, so request shapes mirror
 * go2rtc and docker-wyze-bridge. All of it is isolated in this file so it can be
 * replaced if Wyze changes its API.
 */

export const AUTH_API = 'https://auth-prod.api.wyze.com'
export const WYZE_API = 'https://api.wyzecam.com/app'
export const CLOUD_API = 'https://app-core.cloud.wyze.com/app'

const APP_NAME = 'com.hualai.WyzeCam'
const DEVICE_APP_VERSION = '2.50.0'
const EVENTS_APP_VERSION = '3.1.6.1'
const V4_APP_ID = '9319141212m2ik'
const V4_APP_SECRET = 'wyze_app_secret_key_132'
const PUBLIC_APP_KEY = 'RckMFKbsds5p6QY3COEXc2ABwNTYY0q18ziEiSEm'
const USER_AGENT = 'WyzeDesktopMonitor/0.1'

const SC_SV = {
  objectList: { sc: '9f275790cab94a72bd206c8876429f3c', sv: '9d74946e652647e9b6c9d59326aef104' },
  default: { sc: '9f275790cab94a72bd206c8876429f3c', sv: 'e1fe392906d54888a9b99b88de4162d7' },
  runAction: { sc: '01dd431d098546f9baf5233724fa2ee2', sv: '2c0edc06d4c5465b8c55af207144f0d9' }
} as const

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>

export interface WyzeSession {
  accessToken: string
  refreshToken: string
  userId: string
  phoneId: string
}

export interface MfaChallenge {
  methods: ('totp' | 'sms')[]
  totpVerificationId?: string
  smsSessionId?: string
  userId?: string
}

export type LoginResult = { kind: 'ok'; session: WyzeSession } | { kind: 'mfa'; challenge: MfaChallenge }

export interface RawDevice {
  mac: string
  nickname: string
  product_model: string
  product_type: string
  firmware_ver?: string
  conn_state?: number
  enr?: string
  device_params?: {
    p2p_id?: string
    p2p_type?: number
    ip?: string
    dtls?: number
    camera_thumbnails?: { thumbnails_url?: string }
  }
}

export interface RawEvent {
  event_id?: string
  device_mac?: string
  event_ts?: number | string
  event_value?: string | number
  tag_list?: (number | string)[]
  file_list?: { type?: number | string; url?: string; file_id?: string }[]
}

export class WyzeApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public endpoint: string
  ) {
    super(`Wyze API ${endpoint} failed (${code}): ${message}`)
  }
}

export class AccessTokenError extends Error {
  constructor() {
    super('Wyze access token expired')
  }
}

export class RateLimitError extends Error {
  constructor(public resetAt: number) {
    super('Wyze API rate limit reached')
  }
}

export function parseResponse(endpoint: string, status: number, headers: Headers, body: unknown): Record<string, unknown> {
  const remaining = Number(headers.get('X-RateLimit-Remaining') ?? '100')
  if (Number.isFinite(remaining) && remaining <= 5) {
    const reset = Date.parse(headers.get('X-RateLimit-Reset-By') ?? '')
    throw new RateLimitError(Number.isFinite(reset) ? reset : Date.now() + 60_000)
  }
  if (!body || typeof body !== 'object') {
    throw new WyzeApiError(String(status), 'empty or invalid response', endpoint)
  }
  const json = body as Record<string, unknown>
  const code = String(json.code ?? json.errorCode ?? (status >= 400 ? status : 0))
  if (code === '2001' || code === '2002') throw new AccessTokenError()
  if (code !== '1' && code !== '0' && code !== '200') {
    const msg = String(json.msg ?? json.description ?? json.message ?? 'unknown error')
    throw new WyzeApiError(code, msg, endpoint)
  }
  return (json.data as Record<string, unknown>) ?? json
}

export class WyzeClient {
  private fetchFn: FetchFn
  session: WyzeSession | null = null
  onSessionChanged: ((s: WyzeSession) => void) | null = null
  private refreshing: Promise<void> | null = null

  constructor(fetchFn: FetchFn = (u, i) => fetch(u, i)) {
    this.fetchFn = fetchFn
  }

  private async post(url: string, body: string, headers: Record<string, string>, endpoint: string) {
    const res = await this.fetchFn(url, {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/json', ...headers },
      signal: AbortSignal.timeout(20_000)
    })
    let json: unknown = null
    try {
      json = await res.json()
    } catch {
      /* handled by parseResponse */
    }
    return parseResponse(endpoint, res.status, res.headers, json)
  }

  private basePayload(kind: keyof typeof SC_SV, appVersion = DEVICE_APP_VERSION): Record<string, unknown> {
    if (!this.session) throw new AccessTokenError()
    return {
      ...SC_SV[kind],
      app_name: APP_NAME,
      app_ver: `${APP_NAME}___${appVersion}`,
      app_version: appVersion,
      phone_system_type: 1,
      ts: Date.now(),
      access_token: this.session.accessToken,
      phone_id: this.session.phoneId
    }
  }

  // ---------- authentication (officially documented developer-key flow) ----------

  async login(email: string, passwordOrHash: string, keyId: string, apiKey: string, phoneId = newPhoneId()): Promise<LoginResult> {
    const data = await this.post(
      `${AUTH_API}/api/user/login`,
      JSON.stringify({ email: email.trim(), password: hashPassword(passwordOrHash) }),
      { keyid: keyId, apikey: apiKey, 'user-agent': USER_AGENT },
      'login'
    )
    return this.handleLogin(data, phoneId)
  }

  async verifyMfa(
    email: string,
    passwordOrHash: string,
    keyId: string,
    apiKey: string,
    method: 'totp' | 'sms',
    verificationId: string,
    code: string,
    phoneId = newPhoneId()
  ): Promise<LoginResult> {
    const data = await this.post(
      `${AUTH_API}/api/user/login`,
      JSON.stringify({
        email: email.trim(),
        password: hashPassword(passwordOrHash),
        mfa_type: method === 'totp' ? 'TotpVerificationCode' : 'PrimaryPhone',
        verification_id: verificationId,
        verification_code: code.trim()
      }),
      { keyid: keyId, apikey: apiKey, 'user-agent': USER_AGENT },
      'login_mfa'
    )
    return this.handleLogin(data, phoneId)
  }

  /** Ask Wyze to text a code to the account's primary phone. Returns the verification id. */
  async sendSmsCode(challenge: MfaChallenge, keyId: string, apiKey: string): Promise<string> {
    if (!challenge.smsSessionId || !challenge.userId) throw new Error('SMS verification is not available for this account')
    const q = new URLSearchParams({ mfaPhoneType: 'Primary', sessionId: challenge.smsSessionId, userId: challenge.userId })
    const data = await this.post(
      `${AUTH_API}/user/login/sendSmsCode?${q}`,
      '{}',
      { 'x-api-key': PUBLIC_APP_KEY, keyid: keyId, apikey: apiKey, 'user-agent': USER_AGENT },
      'send_sms'
    )
    const id = data.session_id
    if (typeof id !== 'string' || !id) throw new Error('Wyze did not return an SMS session')
    return id
  }

  private handleLogin(data: Record<string, unknown>, phoneId: string): LoginResult {
    if (typeof data.access_token === 'string' && data.access_token) {
      this.session = {
        accessToken: data.access_token,
        refreshToken: String(data.refresh_token ?? ''),
        userId: String(data.user_id ?? ''),
        phoneId
      }
      this.onSessionChanged?.(this.session)
      return { kind: 'ok', session: this.session }
    }
    const options = Array.isArray(data.mfa_options) ? (data.mfa_options as string[]) : []
    if (options.length > 0) {
      const details = (data.mfa_details ?? {}) as { totp_apps?: { app_id?: string }[] }
      const methods: ('totp' | 'sms')[] = []
      if (options.includes('TotpVerificationCode')) methods.push('totp')
      if (options.includes('PrimaryPhone')) methods.push('sms')
      return {
        kind: 'mfa',
        challenge: {
          methods,
          totpVerificationId: details.totp_apps?.[0]?.app_id,
          smsSessionId: typeof data.sms_session_id === 'string' ? data.sms_session_id : undefined,
          userId: typeof data.user_id === 'string' ? data.user_id : undefined
        }
      }
    }
    throw new WyzeApiError('no_token', 'Wyze returned neither a token nor a verification request', 'login')
  }

  async refresh(): Promise<void> {
    if (this.refreshing) return this.refreshing
    this.refreshing = (async () => {
      if (!this.session?.refreshToken) throw new AccessTokenError()
      const payload = { ...this.basePayload('default'), refresh_token: this.session.refreshToken }
      const data = await this.post(`${WYZE_API}/user/refresh_token`, JSON.stringify(payload), { 'user-agent': USER_AGENT }, 'refresh_token')
      if (typeof data.access_token !== 'string') throw new AccessTokenError()
      this.session = {
        ...this.session,
        accessToken: data.access_token,
        refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : this.session.refreshToken
      }
      this.onSessionChanged?.(this.session)
    })()
    try {
      await this.refreshing
    } finally {
      this.refreshing = null
    }
  }

  /** Runs a call, refreshing the access token once if Wyze reports it expired. */
  private async authed<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call()
    } catch (e) {
      if (!(e instanceof AccessTokenError)) throw e
      await this.refresh()
      return call()
    }
  }

  // ---------- devices ----------

  async getDevices(): Promise<RawDevice[]> {
    return this.authed(async () => {
      const data = await this.post(
        `${WYZE_API}/v2/home_page/get_object_list`,
        JSON.stringify(this.basePayload('objectList')),
        { 'user-agent': USER_AGENT },
        'get_object_list'
      )
      const list = Array.isArray(data.device_list) ? (data.device_list as RawDevice[]) : []
      return list.filter((d) => d && d.product_type === 'Camera' && typeof d.mac === 'string')
    })
  }

  async runAction(mac: string, model: string, actionKey: string): Promise<void> {
    await this.authed(() =>
      this.post(
        `${WYZE_API}/v2/auto/run_action`,
        JSON.stringify({
          ...this.basePayload('runAction'),
          action_params: {},
          action_key: actionKey,
          instance_id: mac,
          provider_key: model,
          custom_string: ''
        }),
        { 'user-agent': USER_AGENT },
        `run_action:${actionKey}`
      )
    )
  }

  // ---------- events (signed v4 API, same as the current Wyze app) ----------

  async getEvents(opts: { macs: string[]; begin: number; end: number; count?: number; newestFirst?: boolean }): Promise<RawEvent[]> {
    return this.authed(async () => {
      if (!this.session) throw new AccessTokenError()
      const body = sortedJson({
        count: Math.min(Math.max(opts.count ?? 20, 1), 20),
        order_by: opts.newestFirst === false ? 1 : 2,
        begin_time: Math.floor(opts.begin),
        end_time: Math.floor(opts.end),
        nonce: String(Date.now()),
        device_id_list: [...new Set(opts.macs)],
        event_value_list: [],
        event_tag_list: []
      })
      const data = await this.post(
        `${CLOUD_API}/v4/device/get_event_list`,
        body,
        {
          phoneid: this.session.phoneId,
          'user-agent': `wyze_ios_${EVENTS_APP_VERSION}`,
          appinfo: `wyze_ios_${EVENTS_APP_VERSION}`,
          appversion: EVENTS_APP_VERSION,
          access_token: this.session.accessToken,
          appid: V4_APP_ID,
          env: 'prod',
          signature2: signV4(V4_APP_SECRET, this.session.accessToken, body)
        },
        'get_event_list'
      )
      return Array.isArray(data.event_list) ? (data.event_list as RawEvent[]) : []
    })
  }
}
