/**
 * Removes secrets from anything that might be logged: tokens, API keys,
 * passwords, camera encryption keys (enr), P2P ids and full wyze:// URLs.
 */
const SECRET_KEYS = new Set([
  'password',
  'access_token',
  'refresh_token',
  'accesstoken',
  'refreshtoken',
  'apikey',
  'api_key',
  'keyid',
  'key_id',
  'enr',
  'p2p_id',
  'p2pid',
  'uid',
  'verification_code',
  'authorization',
  'signature2',
  'totp',
  'src'
])

const PATTERNS: [RegExp, string][] = [
  [/wyze:\/\/[^\s"']+/gi, 'wyze://[redacted]'],
  [/(Basic|Bearer)\s+[A-Za-z0-9+/=._-]+/g, '$1 [redacted]'],
  [/([?&](?:enr|uid|mac|src|access_token|password)=)[^&\s"']+/gi, '$1[redacted]'],
  [/("(?:password|access_token|refresh_token|apikey|api_key|keyid|key_id|enr|p2p_id|verification_code)"\s*:\s*")[^"]*"/gi, '$1[redacted]"']
]

export function redactString(input: string): string {
  let out = input
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep)
  return out
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[depth]'
  if (typeof value === 'string') return redactString(value)
  if (value instanceof Error) return redactString(`${value.name}: ${value.message}`)
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEYS.has(k.toLowerCase()) ? '[redacted]' : redact(v, depth + 1)
    }
    return out
  }
  return value
}

/** Show only the first character and domain of an email address. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split('@')
  if (!domain) return '[email]'
  return `${user.slice(0, 1)}***@${domain}`
}
