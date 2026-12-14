import { EventEmitter } from 'node:events'
import type { AuthState, LoginRequest, MfaMethod } from '@shared/types'
import { hashPassword } from '../cloud/crypto'
import { AccessTokenError, type MfaChallenge, type WyzeClient, WyzeApiError } from '../cloud/wyzeClient'
import type { CredentialStore } from './credentialStore'
import { createLogger } from '../util/logger'
import { maskEmail } from '../util/redact'

const log = createLogger('auth')
const REFRESH_EVERY_MS = 12 * 60 * 60 * 1000

interface Pending {
  email: string
  passwordHash: string
  keyId: string
  apiKey: string
  remember: boolean
  challenge: MfaChallenge
  smsVerificationId?: string
}

export function friendlyAuthError(e: unknown): string {
  if (e instanceof WyzeApiError) {
    if (['1000', '1001', '2000', '1004'].includes(e.code)) return 'Wyze rejected the email or password.'
    if (e.code === '1003' || /api ?key/i.test(e.message)) return 'Wyze rejected the API Key ID or API Key. Check them at developer-api-console.wyze.com.'
    if (/verification|code/i.test(e.message)) return 'That verification code was not accepted. Try a fresh code.'
    return `Wyze sign-in failed: ${e.message}`
  }
  if (e instanceof Error && e.name === 'TimeoutError') return 'Could not reach Wyze (request timed out). Check your internet connection.'
  if (e instanceof Error) return e.message
  return 'Sign-in failed.'
}

export class AuthService extends EventEmitter {
  state: AuthState = { status: 'signed_out' }
  private pending: Pending | null = null
  private account: { email: string; keyId: string; apiKey: string; remember: boolean } | null = null
  private timer: NodeJS.Timeout | null = null

  constructor(
    private client: WyzeClient,
    private store: CredentialStore
  ) {
    super()
    client.onSessionChanged = (session) => {
      if (this.account?.remember) this.store.updateSession(session)
    }
  }

  private setState(s: AuthState) {
    this.state = s
    this.emit('state', s)
  }

  /** Restores the previous session on launch. Never prompts; falls back to signed out. */
  async restore(): Promise<void> {
    const saved = this.store.load()
    if (!saved || (!saved.session && !saved.passwordHash)) return
    this.setState({ status: 'restoring' })
    this.account = { email: saved.email, keyId: saved.keyId, apiKey: saved.apiKey, remember: true }
    try {
      if (saved.session) {
        this.client.session = saved.session
        await this.client.getDevices() // validates the token, refreshing it if needed
      } else if (saved.passwordHash) {
        const r = await this.client.login(saved.email, `md5:${saved.passwordHash}`, saved.keyId, saved.apiKey)
        if (r.kind === 'mfa') throw new Error('Two-factor verification is required. Please sign in again.')
      }
      log.info('session restored', { email: maskEmail(saved.email) })
      this.signedIn(saved.email)
    } catch (e) {
      // Token refresh failed: try a fresh login with the stored hash before giving up.
      if (e instanceof AccessTokenError && saved.passwordHash) {
        try {
          const r = await this.client.login(saved.email, `md5:${saved.passwordHash}`, saved.keyId, saved.apiKey)
          if (r.kind === 'ok') return this.signedIn(saved.email)
        } catch (e2) {
          log.warn('re-login failed', e2)
        }
      }
      // Offline at launch: keep the saved session and let camera refresh retry later.
      if (!(e instanceof AccessTokenError) && !(e instanceof WyzeApiError) && saved.session) {
        log.warn('Wyze unreachable while restoring; keeping saved session', e)
        return this.signedIn(saved.email)
      }
      log.warn('could not restore session', e)
      this.client.session = null
      this.setState({ status: 'signed_out', error: 'Your Wyze session expired. Please sign in again.' })
    }
  }

  async login(req: LoginRequest): Promise<AuthState> {
    const email = req.email.trim()
    if (!email || !req.password || !req.keyId.trim() || !req.apiKey.trim()) {
      this.setState({ status: 'signed_out', error: 'Email, password, API Key ID and API Key are all required.' })
      return this.state
    }
    const passwordHash = hashPassword(req.password)
    const keyId = req.keyId.trim()
    const apiKey = req.apiKey.trim()
    try {
      const r = await this.client.login(email, `md5:${passwordHash}`, keyId, apiKey)
      this.account = { email, keyId, apiKey, remember: req.remember }
      if (r.kind === 'mfa') {
        this.pending = { email, passwordHash, keyId, apiKey, remember: req.remember, challenge: r.challenge }
        this.setState({ status: 'mfa_required', email, methods: r.challenge.methods })
        return this.state
      }
      this.persist(passwordHash)
      this.signedIn(email)
    } catch (e) {
      log.warn('login failed', e)
      this.setState({ status: 'signed_out', error: friendlyAuthError(e) })
    }
    return this.state
  }

  async requestSms(): Promise<AuthState> {
    const p = this.pending
    if (!p) return this.state
    try {
      p.smsVerificationId = await this.client.sendSmsCode(p.challenge, p.keyId, p.apiKey)
      this.setState({ status: 'mfa_required', email: p.email, methods: p.challenge.methods })
    } catch (e) {
      this.setState({ status: 'mfa_required', email: p.email, methods: p.challenge.methods, error: friendlyAuthError(e) })
    }
    return this.state
  }

  async submitMfa(method: MfaMethod, code: string): Promise<AuthState> {
    const p = this.pending
    if (!p) return this.state
    const verificationId = method === 'totp' ? p.challenge.totpVerificationId : p.smsVerificationId
    if (!verificationId) {
      const error = method === 'sms' ? 'Request a text message code first.' : 'Wyze did not offer authenticator-app verification.'
      this.setState({ status: 'mfa_required', email: p.email, methods: p.challenge.methods, error })
      return this.state
    }
    try {
      const r = await this.client.verifyMfa(p.email, `md5:${p.passwordHash}`, p.keyId, p.apiKey, method, verificationId, code)
      if (r.kind !== 'ok') throw new Error('Wyze asked for another verification step. Please try again.')
      this.pending = null
      this.persist(p.passwordHash)
      this.signedIn(p.email)
    } catch (e) {
      log.warn('mfa failed', e)
      this.setState({ status: 'mfa_required', email: p.email, methods: p.challenge.methods, error: friendlyAuthError(e) })
    }
    return this.state
  }

  logout(): void {
    this.pending = null
    this.account = null
    this.client.session = null
    this.store.clear()
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.setState({ status: 'signed_out' })
  }

  private persist(passwordHash: string) {
    if (!this.account) return
    if (!this.account.remember) {
      this.store.clear()
      return
    }
    const saved = this.store.save({
      email: this.account.email,
      keyId: this.account.keyId,
      apiKey: this.account.apiKey,
      passwordHash,
      session: this.client.session ?? undefined
    })
    if (!saved) log.warn('OS encryption unavailable; credentials kept in memory only')
  }

  private signedIn(email: string) {
    this.setState({ status: 'signed_in', email })
    if (this.timer) clearInterval(this.timer)
    this.timer = setInterval(() => {
      this.client.refresh().catch((e) => log.warn('scheduled token refresh failed', e))
    }, REFRESH_EVERY_MS)
    this.timer.unref?.()
  }
}
