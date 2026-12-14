#!/usr/bin/env node
// Builds the wyze-core streaming sidecar from a pinned go2rtc commit plus the
// overlay in ./overlay. Requires Go (version from go2rtc's go.mod) and git.
//
// Usage:
//   node sidecar/build.mjs                 # build for the current platform
//   node sidecar/build.mjs mac-arm64 mac-x64 win-x64
//   node sidecar/build.mjs --test          # also run the overlay's Go tests

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const ref = readFileSync(join(here, 'GO2RTC_REF'), 'utf8').trim()
const work = join(here, '.build', 'go2rtc')

const TARGETS = {
  'mac-arm64': { GOOS: 'darwin', GOARCH: 'arm64', exe: 'wyze-core' },
  'mac-x64': { GOOS: 'darwin', GOARCH: 'amd64', exe: 'wyze-core' },
  'win-x64': { GOOS: 'windows', GOARCH: 'amd64', exe: 'wyze-core.exe' },
  'win-arm64': { GOOS: 'windows', GOARCH: 'arm64', exe: 'wyze-core.exe' },
  'linux-x64': { GOOS: 'linux', GOARCH: 'amd64', exe: 'wyze-core' }
}

function currentTarget() {
  const os = { darwin: 'mac', win32: 'win', linux: 'linux' }[process.platform]
  return `${os}-${process.arch}`
}

const args = process.argv.slice(2)
const runTests = args.includes('--test')
const targets = args.filter((a) => !a.startsWith('--'))
if (targets.length === 0) targets.push(currentTarget())

function run(cmd, cmdArgs, opts = {}) {
  console.log(`$ ${cmd} ${cmdArgs.join(' ')}`)
  execFileSync(cmd, cmdArgs, { stdio: 'inherit', ...opts })
}

// 1. Fetch go2rtc at the pinned commit (shallow, verified by commit id).
if (!existsSync(join(work, '.git'))) {
  mkdirSync(work, { recursive: true })
  run('git', ['init', '-q'], { cwd: work })
  run('git', ['remote', 'add', 'origin', 'https://github.com/AlexxIT/go2rtc.git'], { cwd: work })
}
run('git', ['fetch', '-q', '--depth', '1', 'origin', ref], { cwd: work })
run('git', ['checkout', '-q', '--force', 'FETCH_HEAD'], { cwd: work })
run('git', ['clean', '-qfdx'], { cwd: work })
const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: work }).toString().trim()
if (head !== ref) throw new Error(`go2rtc checkout mismatch: wanted ${ref}, got ${head}`)

// 2. Apply the overlay (adds files; replaces main.go with the trimmed module list).
cpSync(join(here, 'overlay'), work, { recursive: true })

// 3. Optional tests for the overlay code.
if (runTests) {
  run('go', ['vet', './pkg/wyze/', './internal/wyzectl/'], { cwd: work })
  run('go', ['test', './pkg/wyze/', './internal/wyzectl/'], { cwd: work })
}

// 4. Cross-compile. Pure Go (CGO disabled), so every target builds on any host.
for (const name of targets) {
  const t = TARGETS[name]
  if (!t) throw new Error(`unknown target ${name}; expected one of ${Object.keys(TARGETS).join(', ')}`)
  const outDir = join(root, 'resources', 'sidecar', name)
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  run('go', ['build', '-trimpath', '-ldflags', '-s -w', '-o', join(outDir, t.exe), '.'], {
    cwd: work,
    env: { ...process.env, CGO_ENABLED: '0', GOOS: t.GOOS, GOARCH: t.GOARCH }
  })
  cpSync(join(work, 'LICENSE'), join(outDir, 'GO2RTC-LICENSE'))
  console.log(`built ${name} -> ${join(outDir, t.exe)}`)
}
