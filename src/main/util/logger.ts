import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { redact, redactString } from './redact'

type Level = 'debug' | 'info' | 'warn' | 'error'

const MAX_BYTES = 5 * 1024 * 1024

let logFile: string | null = null

export function initLogger(dir: string): string {
  mkdirSync(dir, { recursive: true })
  logFile = join(dir, 'wyze-desktop.log')
  return logFile
}

function rotate(): void {
  if (!logFile || !existsSync(logFile)) return
  try {
    if (statSync(logFile).size > MAX_BYTES) renameSync(logFile, `${logFile}.1`)
  } catch {
    /* ignore rotation errors */
  }
}

function write(level: Level, scope: string, msg: string, data?: unknown): void {
  const line = `${new Date().toISOString()} ${level.toUpperCase()} [${scope}] ${redactString(msg)}${
    data === undefined ? '' : ' ' + JSON.stringify(redact(data))
  }`
  if (level === 'error' || level === 'warn') console.error(line)
  else if (process.env.WYZE_DEBUG) console.log(line)
  if (logFile) {
    rotate()
    try {
      appendFileSync(logFile, line + '\n', { mode: 0o600 })
    } catch {
      /* disk errors must never crash the app */
    }
  }
}

export function createLogger(scope: string) {
  return {
    debug: (msg: string, data?: unknown) => write('debug', scope, msg, data),
    info: (msg: string, data?: unknown) => write('info', scope, msg, data),
    warn: (msg: string, data?: unknown) => write('warn', scope, msg, data),
    error: (msg: string, data?: unknown) => write('error', scope, msg, data)
  }
}

export type Logger = ReturnType<typeof createLogger>
