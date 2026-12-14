# Architecture

```
┌──────────────────────── Electron app ────────────────────────┐
│ Renderer (React, sandboxed, CSP)                              │
│   Dashboard · Live · Recordings · Cameras · Alerts · Settings │
│   <wyze-video> player (go2rtc video-rtc.js: WebRTC → MSE)     │
│        │ window.wyze (typed IPC, preload)    │ ws://127.0.0.1 │
│ Main process (Node)                          │ (auth header   │
│   auth/       AuthService, CredentialStore   │  injected by   │
│   cloud/      WyzeClient, mappers            │  main)         │
│   cameras/    CameraRegistry                 │                │
│   streaming/  Sidecar supervisor, StreamService               │
│   controls/   ControlService                                  │
│   recordings/ RecordingService (cloud events + local MP4)     │
│   notifications/ MotionMonitor                                │
│   settings/   SettingsService                                 │
└──────────────┬──────────────────────────────┬─────────────────┘
               │ HTTPS                         │ loopback HTTP/WS (Basic auth)
        Wyze cloud                     wyze-core (go2rtc build, Go)
   auth-prod.api.wyze.com                 ├─ wyze:// source (TUTK P2P + DTLS)
   api.wyzecam.com                        ├─ wyzectl: PTZ + settings, in-memory streams
   app-core.cloud.wyze.com                └─ WebRTC / MSE / MP4 outputs
                                                 │ UDP, local network
                                           Wyze cameras
```

## Modules (as the spec requested)

| Concern | Code |
|---|---|
| Authentication | `src/main/auth/`, `src/main/cloud/wyzeClient.ts` (login, MFA, refresh) |
| Camera discovery | `src/main/cameras/cameraRegistry.ts`, `src/main/cloud/mappers.ts`, `src/shared/models.ts` |
| Video streaming | `sidecar/` (engine), `src/main/streaming/`, `src/renderer/src/player/` |
| Camera controls | `src/main/controls/`, `sidecar/overlay/internal/wyzectl/`, `sidecar/overlay/pkg/wyze/control.go` |
| Recording playback | `src/main/recordings/`, `src/renderer/src/pages/Recordings.tsx` |
| Notifications | `src/main/notifications/motionMonitor.ts` |
| User interface | `src/renderer/` |

The streaming connector is the only part that depends on community protocol work. Replacing it means providing another engine that accepts `POST /api/wyzectl/streams` and `POST /api/wyzectl/command` and serves go2rtc's `/api/ws` protocol.

## Security model

- **Credentials**: password is hashed (Wyze's triple-MD5) immediately; the hash, API key and tokens are only written to disk encrypted with Electron `safeStorage` (macOS Keychain / Windows DPAPI). If OS encryption is unavailable, nothing is persisted.
- **Camera keys** (`enr`, P2P id, IP) stay in memory in the main process and the engine. They are never written to disk, never sent to the renderer, and are redacted from logs.
- **Engine**: listens on `127.0.0.1` only, random ports, random per-launch password, authentication required even for local clients (`local_auth: true`). Its config file holds no camera secrets and is deleted on exit.
- **Renderer**: `contextIsolation`, `sandbox`, no Node integration, strict CSP, navigation and pop-ups blocked, only https links open externally, microphone permission only for the main window.
- **IPC**: every handler checks the sender is the main window and validates its inputs.
- **Recordings protocol** (`wyzerec://`) serves only files inside the recordings folder (path traversal blocked).
- **Logs**: tokens, keys, passwords, `wyze://` URLs and Authorization headers are redacted; emails are masked.

## Performance

- One engine connection per camera and quality is shared by every view showing it; grid tiles use SD by default.
- When a dashboard tile is expanded, the other tiles disconnect instead of decoding in the background.
- Video is decoded by Chromium's media pipeline (hardware-accelerated on macOS and Windows where the GPU supports H.264/H.265).
- Engine and players reconnect automatically with backoff; engine crashes are restarted by the supervisor.
