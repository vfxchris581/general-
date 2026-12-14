import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** Small JSON document persisted atomically (write temp file, then rename). */
export class JsonStore<T extends object> {
  private value: T

  constructor(
    private file: string,
    defaults: T,
    private mode = 0o600
  ) {
    this.value = { ...defaults, ...this.load() }
  }

  private load(): Partial<T> {
    if (!existsSync(this.file)) return {}
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8'))
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }

  get(): T {
    return this.value
  }

  set(next: T): void {
    this.value = next
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: this.mode })
    renameSync(tmp, this.file)
  }

  update(patch: Partial<T>): T {
    this.set({ ...this.value, ...patch })
    return this.value
  }
}
