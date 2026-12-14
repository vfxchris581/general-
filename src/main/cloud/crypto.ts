import { createHash, createHmac, randomBytes } from 'node:crypto'

const md5 = (s: string) => createHash('md5').update(s, 'utf8').digest('hex')

/**
 * Wyze's login expects the password hashed with MD5 three times. The result is
 * still a password equivalent, so it is only ever stored encrypted.
 */
export function hashPassword(password: string): string {
  let encoded = password.trim()
  for (const prefix of ['hashed:', 'md5:']) {
    if (encoded.toLowerCase().startsWith(prefix)) return encoded.slice(prefix.length)
  }
  for (let i = 0; i < 3; i++) encoded = md5(encoded)
  return encoded
}

/** JSON with sorted keys and no whitespace, as required by the signed v4 API. */
export function sortedJson(payload: Record<string, unknown>): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort)
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.keys(v as object)
          .sort()
          .map((k) => [k, sort((v as Record<string, unknown>)[k])])
      )
    }
    return v
  }
  return JSON.stringify(sort(payload))
}

/** "signature2" header for app-core.cloud.wyze.com v4 endpoints. */
export function signV4(appSecret: string, accessToken: string, body: string): string {
  const key = md5(accessToken + appSecret)
  return createHmac('md5', key).update(body, 'utf8').digest('hex')
}

export function newPhoneId(): string {
  const b = randomBytes(16)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
