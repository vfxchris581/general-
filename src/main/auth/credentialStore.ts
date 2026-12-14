import { JsonStore } from '../store/jsonStore'
import type { WyzeSession } from '../cloud/wyzeClient'

/** OS-level encryption (Electron safeStorage: Keychain on macOS, DPAPI on Windows). */
export interface Encryptor {
  isAvailable(): boolean
  encrypt(plain: string): string
  decrypt(cipher: string): string
}

export interface StoredAccount {
  email: string
  keyId: string
  apiKey: string
  /** Wyze's triple-MD5 password hash; only kept when the user chose "remember me". */
  passwordHash?: string
  session?: WyzeSession
}

interface Envelope {
  version: 1
  payload?: string
}

/**
 * Persists account credentials and tokens. Everything is encrypted with the OS
 * keychain before it touches disk. If OS encryption is unavailable nothing is
 * persisted and the user signs in each launch.
 */
export class CredentialStore {
  private store: JsonStore<Envelope>

  constructor(
    file: string,
    private crypto: Encryptor
  ) {
    this.store = new JsonStore<Envelope>(file, { version: 1 })
  }

  canPersist(): boolean {
    return this.crypto.isAvailable()
  }

  load(): StoredAccount | null {
    const payload = this.store.get().payload
    if (!payload || !this.crypto.isAvailable()) return null
    try {
      const parsed = JSON.parse(this.crypto.decrypt(payload)) as StoredAccount
      return parsed.email && parsed.keyId && parsed.apiKey ? parsed : null
    } catch {
      return null
    }
  }

  save(account: StoredAccount): boolean {
    if (!this.crypto.isAvailable()) return false
    this.store.set({ version: 1, payload: this.crypto.encrypt(JSON.stringify(account)) })
    return true
  }

  updateSession(session: WyzeSession): void {
    const current = this.load()
    if (current) this.save({ ...current, session })
  }

  clear(): void {
    this.store.set({ version: 1 })
  }
}
