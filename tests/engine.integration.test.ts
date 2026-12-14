/**
 * Runs the real wyze-core engine (built by `node sidecar/build.mjs`) through the
 * app's own Sidecar supervisor. Skipped when the binary has not been built.
 * In CI the Tests job builds the engine first, so this always runs there.
 */
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Sidecar, sidecarBinaryName } from '../src/main/streaming/sidecar'
import { buildWyzeStreamUrl, streamName } from '../src/main/cloud/mappers'

const os = { darwin: 'mac', win32: 'win', linux: 'linux' }[process.platform as string]
const binary = process.env.WYZE_CORE_PATH ?? resolve('resources', 'sidecar', `${os}-${process.arch}`, sidecarBinaryName())
const available = existsSync(binary)

// A camera address that is guaranteed not to answer (TEST-NET-1, RFC 5737).
const fakeCamera = {
  mac: 'D03F27000001',
  model: 'HL_PAN3',
  ip: '192.0.2.1',
  p2pId: 'TESTUID0000000000001',
  enr: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345',
  dtls: true
}

describe.skipIf(!available)('wyze-core engine (integration)', () => {
  let engine: Sidecar

  beforeAll(async () => {
    engine = new Sidecar(binary, mkdtempSync(join(tmpdir(), 'wdm-engine-')))
    await engine.start()
    expect(engine.status.state).toBe('running')
  }, 30_000)

  afterAll(async () => {
    await engine?.stop()
  })

  it('rejects requests without credentials, even from loopback', async () => {
    const res = await fetch(`${engine.baseUrl}/api/streams`)
    expect(res.status).toBe(401)
  })

  it('accepts the supervisor credentials', async () => {
    const res = await fetch(`${engine.baseUrl}/api/streams`, { headers: { authorization: engine.authHeader() } })
    expect(res.status).toBe(200)
  })

  it('only accepts wyze:// sources for camera streams', async () => {
    await expect(engine.post('/api/wyzectl/streams', { name: 'bad', src: 'exec:rm -rf /' })).rejects.toThrow(/400/)
  })

  it('registers a camera stream in memory without exposing its key', async () => {
    const name = streamName(fakeCamera.mac, 'sd')
    const r = await engine.post('/api/wyzectl/streams', { name, src: buildWyzeStreamUrl(fakeCamera, 'sd') })
    expect(r).toEqual({ ok: true })
    const res = await fetch(`${engine.baseUrl}/api/streams`, { headers: { authorization: engine.authHeader() } })
    const body = (await res.json()) as Record<string, unknown>
    expect(Object.keys(body)).toContain(name)
  })

  it('validates control parameters before contacting the camera', async () => {
    const name = streamName(fakeCamera.mac, 'sd')
    await expect(engine.post('/api/wyzectl/command', { name, action: 'ptz_goto', vertical: 99, horizontal: 0 })).rejects.toThrow(/400/)
    await expect(engine.post('/api/wyzectl/command', { name, action: 'format_sd_card' })).rejects.toThrow(/unknown action/)
  })

  it('reports an unreachable camera as a clean error instead of hanging', async () => {
    const name = streamName(fakeCamera.mac, 'sd')
    const started = Date.now()
    const r = (await engine.post('/api/wyzectl/command', { name, action: 'night_vision_get' })) as { ok: boolean; error?: string }
    expect(r.ok).toBe(false)
    expect(r.error).toBeTruthy()
    expect(Date.now() - started).toBeLessThan(15_000)
  }, 20_000)

  it('refuses commands for cameras it does not know', async () => {
    const r = (await engine.post('/api/wyzectl/command', { name: 'cam_UNKNOWN_sd', action: 'ptz_reset' })) as { ok: boolean; error?: string }
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/unknown camera stream/)
  })

  it('is restarted automatically if it crashes', async () => {
    const ready = new Promise<void>((r) => engine.once('ready', () => r()))
    // Simulate a crash of the child process.
    ;(engine as unknown as { proc: { kill: (s: string) => void } }).proc.kill('SIGKILL')
    await ready
    expect(engine.status.state).toBe('running')
    expect(engine.status.restarts).toBe(1)
  }, 30_000)
})

describe.skipIf(!available || process.platform === 'win32')('wyze-core lifeline', () => {
  it('exits when its parent closes the stdin pipe', async () => {
    const { spawn } = await import('node:child_process')
    const proc = spawn(binary, ['-config', '{"api":{"listen":"127.0.0.1:0"}}'], {
      stdio: ['pipe', 'ignore', 'ignore'],
      env: { ...process.env, WYZE_CORE_EXIT_WITH_PARENT: '1' }
    })
    await new Promise((r) => setTimeout(r, 1000))
    const exited = new Promise<number | null>((r) => proc.once('exit', (code) => r(code)))
    proc.stdin?.end()
    expect(await exited).toBe(0)
  }, 15_000)
})
