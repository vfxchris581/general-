# Wyze Desktop Monitor

Watch, control and review your Wyze cameras on **macOS** and **Windows** without picking up your phone.

![build](https://github.com/vfxchris581/general-/actions/workflows/build.yml/badge.svg)

> **Status: built and unit-tested, not yet verified with a real Wyze camera.** Live video, pan/tilt and settings use protocol details that can only be confirmed on hardware. Please work through [docs/TESTING_WITH_REAL_CAMERAS.md](docs/TESTING_WITH_REAL_CAMERAS.md) and report results.
>
> Not affiliated with or endorsed by Wyze Labs.

## What it does

- **Live video**: low-latency WebRTC (MSE fallback), HD/SD, audio with mute and volume, full screen, automatic reconnection.
- **Dashboard**: 1, 2, 4, 8 and 16-camera layouts, drag to rearrange, double-click to expand, saved layouts.
- **Camera controls** (only those your model supports): pan/tilt, home position, saved positions, night vision, motion detection, motion tracking, pan scan, siren, restart, two-way audio.
- **Recordings**: Wyze cloud event clips by date with a 24-hour timeline, play/pause/rewind/fast-forward/speed; download clips; record live video to your computer (`Camera/Date/time.mp4`); snapshots.
- **Motion alerts**: desktop notifications with sound, per-camera on/off, history.
- **Camera management**: status (Online / Offline / Connecting / Streaming), rename, hide/show, per-camera alerts.

## How it connects (read this)

Wyze has **no official live-streaming API**. What is official is the personal **API key** used to sign in. Live video therefore comes from a bundled engine built on [go2rtc](https://github.com/AlexxIT/go2rtc), which talks directly to your cameras on your home network using the same encrypted P2P protocol as the Wyze app. Full details, sources and a per-model table: [docs/WYZE_INTEGRATION.md](docs/WYZE_INTEGRATION.md).

What that means in practice:

| | |
|---|---|
| ✅ Wyze Cam v2/v3/v3 Pro/v4, **Pan v1/v2/v3**, Doorbell v1/v2, Floodlight | Native live video **on the same network**, firmware with DTLS required |
| ↪️ Wyze Cam OG, OG Telephoto, Pan v4 | Not supported by the engine yet → “Open in Wyze Web View” (official; free for one camera for one month, Cam Plus for more) |
| ⚠️ Battery cameras (Outdoor, Battery Cam Pro, Doorbell Pro) | No live view; cloud event clips only |
| 🌐 Away from home | Needs a VPN to your home network, or use Wyze Web View |

No subscription is needed for native live video. Cloud event clips follow your Wyze plan (short clips with a cool-down on the free tier).

## Install

Download the latest installer from [Releases](https://github.com/vfxchris581/general-/releases) (or the newest successful run under **Actions → Build → Artifacts**).

**macOS** (`Wyze-Desktop-Monitor-<version>-mac-arm64.dmg` for Apple Silicon, `-mac-x64.dmg` for Intel): open the DMG and drag the app to Applications. The app is not notarised by Apple, so the first time **right-click the app → Open → Open**. If macOS says the app is damaged, run `xattr -dr com.apple.quarantine "/Applications/Wyze Desktop Monitor.app"`. Allow **Local Network** access when asked; it is needed to reach your cameras.

**Windows 10/11** (`Wyze-Desktop-Monitor-Setup-<version>-win-x64.exe`): run the installer. SmartScreen may warn because the installer isn't code-signed: **More info → Run anyway**. Allow the app through Windows Firewall on **private** networks so it can reach your cameras.

## First run

1. Create a free API key at the [Wyze Developer Console](https://developer-api-console.wyze.com/#/apikey/view) ([Wyze's guide](https://support.wyze.com/hc/en-us/articles/16129834216731-Creating-an-API-Key)). You get an **API Key ID** and an **API Key**. Keys last a year.
2. Open Wyze Desktop Monitor and enter your Wyze email, password, API Key ID and API Key. Enter your 2-step code if asked.
3. Your cameras appear on the Dashboard. Make sure your computer is on the same network as the cameras.

## Build from source

Requirements: Node.js 22+, Go 1.26+ (from go2rtc's `go.mod`), git.

```bash
npm install
npm run sidecar          # builds the streaming engine for this computer
npm run dev              # run the app in development mode
npm test                 # unit tests
npm run typecheck
npm run sidecar:test     # Go tests for the engine extensions
```

Installers:

```bash
node sidecar/build.mjs mac-arm64 mac-x64 && npm run dist:mac    # on macOS → dist/*.dmg
node sidecar/build.mjs win-x64 && npm run dist:win              # on Windows → dist/*.exe
```

GitHub Actions ([.github/workflows/build.yml](.github/workflows/build.yml)) runs the tests, builds the engine for every target, and produces the macOS DMGs and the Windows installer on every push. Pushing a tag like `v0.1.0` publishes a GitHub Release with both.

To sign and notarise for macOS, add `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` secrets and remove `identity: "-"` from `electron-builder.yml`.

## Project layout

```
src/main/        Electron main process: auth, Wyze cloud client, cameras, streaming supervisor,
                 controls, recordings, motion alerts, settings
src/preload/     Typed, minimal bridge to the UI
src/renderer/    React UI
src/shared/      Types, camera model catalogue, layout logic
sidecar/         Streaming engine: pinned go2rtc + Wyze control extensions (Go)
tests/           Unit tests (Vitest); Go tests live next to the Go code
docs/            Integration research, architecture, real-camera test plan
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the security model and module boundaries.

## Privacy and security

- Your password is only sent to Wyze. It is hashed straight away and, if you tick “Keep me signed in”, stored only encrypted by your OS keychain.
- Camera keys never touch the disk and never leave the app; video goes straight from camera to computer over your LAN.
- Logs redact tokens, keys and passwords.

## Credits

- [go2rtc](https://github.com/AlexxIT/go2rtc) by Alexey Khit and contributors (MIT): streaming engine and `video-rtc.js` player.
- Protocol notes from [docker-wyze-bridge](https://github.com/mrlt8/docker-wyze-bridge) and [wyze-sdk](https://github.com/shauntarves/wyze-sdk).

MIT licence.
