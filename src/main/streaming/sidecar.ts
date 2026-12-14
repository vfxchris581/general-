import { type ChildProcess, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import type { SidecarStatus } from '@shared/types'
import { backoffDelay } from './backoff'
import { createLogger } from '../util/logger'
import { redactString } from '../util/redact'

const log = createLogger('sidecar')
const HEALTHY_RESET_MS = 60_000

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

export function sidecarBinaryName(platform = process.platform): string {
  return platform === 'win32' ? 'wyze-core.exe' : 'wyze-core'
}

export function resolveSidecarPath(opts: { packaged: boolean; resourcesPath: string; appPath: string }): string {
  if (process.env.WYZE_CORE_PATH) return process.env.WYZE_CORE_PATH
  const exe = sidecarBinaryName()
  if (opts.packaged) return join(opts.resourcesPath, 'sidecar', exe)
  const os = { darwin: 'mac', win32: 'win', linux: 'linux' }[process.platform as string] ?? process.platform
  return join(opts.appPath, 'resources', 'sidecar', `${os}-${process.arch}`, exe)
}

export interface SidecarConfigInput {
  apiPort: number
  webrtcPort: number
  username: string
  password: string
}

/** go2rtc configuration: loopback only, authentication required even for local clients. */
export function buildSidecarConfig(c: SidecarConfigInput): Record<string, unknown> {
  return {
    api: {
      listen: `127.0.0.1:${c.apiPort}`,
      username: c.username,
      password: c.password,
      local_auth: true,
      origin: '*'
    },
    webrtc: {
      listen: `127.0.0.1:${c.webrtcPort}`,
      candidates: [`127.0.0.1:${c.webrtcPort}`]
    },
    log: { level: 'info', format: 'text' },
    streams: {}
  }
}

/**
 * Runs and supervises the wyze-core streaming engine (go2rtc build). Restarts it
 * with exponential backoff if it exits, and emits 'ready' every time a fresh
 * process is healthy so streams can be re-registered.
 */
export class Sidecar extends EventEmitter {
  private proc: ChildProcess | null = null
  private stopping = false
  private attempt = 0
  private restarts = 0
  private healthyTimer: NodeJS.Timeout | null = null
  private restartTimer: NodeJS.Timeout | null = null
  private configFile: string
  status: SidecarStatus = { state: 'stopped', restarts: 0 }
  apiPort = 0
  webrtcPort = 0
  readonly username = 'wdm'
  readonly password = randomBytes(24).toString('base64url')

  constructor(
    private binary: string,
    runtimeDir: string
  ) {
    super()
    mkdirSync(runtimeDir, { recursive: true })
    this.configFile = join(runtimeDir, 'wyze-core.json')
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.apiPort}`
  }

  get wsBase(): string {
    return `ws://127.0.0.1:${this.apiPort}`
  }

  authHeader(): string {
    return 'Basic ' + Buffer.from(`${this.username}:${this.password}`).toString('base64')
  }

  isRunning(): boolean {
    return this.status.state === 'running'
  }

  private setStatus(state: SidecarStatus['state'], message?: string) {
    this.status = { state, message, restarts: this.restarts }
    this.emit('status', this.status)
  }

  async start(): Promise<void> {
    this.stopping = false
    if (!existsSync(this.binary)) {
      this.setStatus('missing', `Streaming engine not found at ${this.binary}. Run "npm run sidecar" to build it.`)
      return
    }
    if (!this.apiPort) this.apiPort = await freePort()
    if (!this.webrtcPort) this.webrtcPort = await freePort()
    await this.launch()
  }

  private async launch(): Promise<void> {
    this.setStatus(this.restarts > 0 ? 'restarting' : 'starting')
    const config = buildSidecarConfig({ apiPort: this.apiPort, webrtcPort: this.webrtcPort, username: this.username, password: this.password })
    writeFileSync(this.configFile, JSON.stringify(config), { mode: 0o600 })

    const proc = spawn(this.binary, ['-config', this.configFile], {
      // stdin stays open as a lifeline: the engine exits when this process goes away.
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, WYZE_CORE_EXIT_WITH_PARENT: '1' },
      windowsHide: true
    })
    this.proc = proc
    const onLine = (buf: Buffer) => {
      for (const line of buf.toString().split(/\r?\n/)) if (line.trim()) log.debug(redactString(line))
    }
    proc.stdout?.on('data', onLine)
    proc.stderr?.on('data', onLine)
    proc.on('error', (e) => log.error('engine process error', e))
    proc.on('exit', (code, signal) => this.onExit(proc, code, signal))

    const healthy = await this.waitHealthy(15_000)
    if (this.proc !== proc) return
    if (!healthy) {
      log.warn('engine did not become healthy in time')
      proc.kill()
      return
    }
    log.info(`engine running on 127.0.0.1:${this.apiPort}`)
    this.setStatus('running')
    this.emit('ready')
    if (this.healthyTimer) clearTimeout(this.healthyTimer)
    this.healthyTimer = setTimeout(() => (this.attempt = 0), HEALTHY_RESET_MS)
  }

  private onExit(proc: ChildProcess, code: number | null, signal: NodeJS.Signals | null) {
    if (this.proc !== proc) return
    this.proc = null
    if (this.healthyTimer) clearTimeout(this.healthyTimer)
    if (this.stopping) {
      this.setStatus('stopped')
      return
    }
    const delay = backoffDelay(this.attempt++)
    this.restarts++
    log.warn(`engine exited (code=${code} signal=${signal}); restarting in ${delay}ms`)
    this.setStatus(this.attempt > 6 ? 'failed' : 'restarting', 'Streaming engine stopped unexpectedly; reconnecting…')
    this.restartTimer = setTimeout(() => void this.launch(), delay)
  }

  async waitHealthy(timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${this.baseUrl}/api`, { headers: { authorization: this.authHeader() }, signal: AbortSignal.timeout(1000) })
        if (res.ok) return true
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 250))
    }
    return false
  }

  /** POST a form to the engine API. */
  async post(path: string, form: Record<string, string | number>): Promise<unknown> {
    const body = new URLSearchParams(Object.entries(form).map(([k, v]): [string, string] => [k, String(v)]))
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { authorization: this.authHeader(), 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(15_000)
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`engine ${path} -> ${res.status}: ${redactString(text.trim())}`)
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }

  async stop(): Promise<void> {
    this.stopping = true
    if (this.restartTimer) clearTimeout(this.restartTimer)
    if (this.healthyTimer) clearTimeout(this.healthyTimer)
    const proc = this.proc
    if (proc) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          proc.kill('SIGKILL')
          resolve()
        }, 3000)
        proc.once('exit', () => {
          clearTimeout(t)
          resolve()
        })
        proc.kill()
      })
    }
    rmSync(this.configFile, { force: true })
    this.setStatus('stopped')
  }
}
