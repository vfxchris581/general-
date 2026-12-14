import { useEffect, useState } from 'react'
import type { MfaMethod } from '@shared/types'
import { useApp } from '../state'

const API_CONSOLE = 'https://developer-api-console.wyze.com/#/apikey/view'
const API_HELP = 'https://support.wyze.com/hc/en-us/articles/16129834216731-Creating-an-API-Key'

export function Login() {
  const { auth } = useApp()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [keyId, setKeyId] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [remember, setRemember] = useState(true)
  const [canPersist, setCanPersist] = useState(true)
  const [busy, setBusy] = useState(false)
  const [method, setMethod] = useState<MfaMethod>('totp')
  const [code, setCode] = useState('')
  const [smsSent, setSmsSent] = useState(false)

  useEffect(() => void window.wyze.canPersistCredentials().then(setCanPersist), [])
  useEffect(() => {
    if (auth.status === 'mfa_required' && !auth.methods.includes(method)) setMethod(auth.methods[0] ?? 'totp')
  }, [auth, method])

  if (auth.status === 'mfa_required') {
    return (
      <div className="login">
        <form
          className="login-card"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            await window.wyze.submitMfa(method, code)
            setBusy(false)
            setCode('')
          }}
        >
          <h1>Two-step verification</h1>
          <p className="muted">Wyze needs a verification code for {auth.email}.</p>
          {auth.methods.length > 1 && (
            <div className="segmented">
              <button type="button" className={method === 'totp' ? 'active' : ''} onClick={() => setMethod('totp')}>
                Authenticator app
              </button>
              <button type="button" className={method === 'sms' ? 'active' : ''} onClick={() => setMethod('sms')}>
                Text message
              </button>
            </div>
          )}
          {method === 'sms' && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                await window.wyze.requestSms()
                setSmsSent(true)
                setBusy(false)
              }}
            >
              {smsSent ? 'Send another code' : 'Text me a code'}
            </button>
          )}
          <label>
            Verification code
            <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} autoFocus />
          </label>
          {auth.error && <p className="error">{auth.error}</p>}
          <button className="btn primary" disabled={busy || code.length < 4}>
            {busy ? 'Verifying…' : 'Verify'}
          </button>
          <button type="button" className="link" onClick={() => void window.wyze.logout()}>
            Start over
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className="login">
      <form
        className="login-card"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          await window.wyze.login({ email, password, keyId, apiKey, remember: remember && canPersist })
          setBusy(false)
          setPassword('')
        }}
      >
        <h1>Connect your Wyze account</h1>
        <p className="muted">
          Wyze requires a personal API key for apps outside its own. Create one (free, valid for a year) at the{' '}
          <button type="button" className="link" onClick={() => void window.wyze.openExternal(API_CONSOLE)}>
            Wyze Developer Console
          </button>{' '}
          (
          <button type="button" className="link" onClick={() => void window.wyze.openExternal(API_HELP)}>
            how-to
          </button>
          ).
        </p>
        <label>
          Wyze email
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Wyze password
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label>
          API Key ID
          <input autoComplete="off" spellCheck={false} required value={keyId} onChange={(e) => setKeyId(e.target.value)} />
        </label>
        <label>
          API Key
          <input type="password" autoComplete="off" spellCheck={false} required value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={remember && canPersist} disabled={!canPersist} onChange={(e) => setRemember(e.target.checked)} />
          Keep me signed in (stored encrypted in your {navigator.userAgent.includes('Mac') ? 'macOS Keychain' : 'Windows account'})
        </label>
        {!canPersist && <p className="muted small">Secure storage isn’t available on this system, so you’ll sign in each time.</p>}
        {auth.status === 'signed_out' && auth.error && <p className="error">{auth.error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="muted small">Your password is sent only to Wyze, and is never stored in plain text.</p>
      </form>
    </div>
  )
}
