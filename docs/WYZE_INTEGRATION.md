# Wyze integration research

_Researched December 2026. Wyze changes its services without notice, so re-check before relying on any of this._

The spec asked for this to be investigated **before** building streaming. This is what was found and what the app does about it.

## 1. What Wyze officially supports

| Capability | Official? | Notes |
|---|---|---|
| Account sign-in for third-party apps | **Yes** | Wyze issues a personal **API Key + Key ID** at <https://developer-api-console.wyze.com>. Login is `POST https://auth-prod.api.wyze.com/api/user/login` with `keyid`/`apikey` headers. Access tokens last 2 days, refresh tokens 30 days, API keys 1 year. Source: [Wyze support, “Creating an API Key”](https://support.wyze.com/hc/en-us/articles/16129834216731-Creating-an-API-Key). |
| Device list, events, actions | **Partly** | The API key unlocks the same `api.wyzecam.com` endpoints the Wyze app uses, but Wyze publishes **no endpoint reference**. Request shapes follow go2rtc and docker-wyze-bridge. |
| Live video in a browser/desktop | **Yes, via Wyze Web View only** | <https://my.wyze.com/live>. Without a subscription it streams **one camera for one month**; Cam Plus / Unlimited unlock all licensed cameras. Battery cams and the Video Doorbell Pro only show event clips there. |
| Live-video API for developers | **No** | Wyze has no public streaming API, SDK or RTSP for current firmware. |
| Push notifications to third-party apps | **No** | Desktop alerts must poll the event list. |

## 2. How this app gets live video

Because there is no official streaming API, native desktop video uses **[go2rtc](https://github.com/AlexxIT/go2rtc)** (MIT licence, v1.9.14+), which added a native Wyze source in 2026. It:

- logs in with the same official API key flow, then reads each camera's local IP, P2P id and encryption key (`enr`) from the device list;
- connects **directly to the camera on your local network** over Wyze's TUTK P2P protocol with DTLS encryption — the same protocol the Wyze app uses;
- outputs WebRTC (low latency) and MSE/MP4.

This is a **community, reverse-engineered protocol implementation, not a Wyze-supported integration.** As the spec required, it is isolated behind a replaceable connector: the `sidecar/` engine plus `src/main/streaming/`. If Wyze changes the protocol, only that part needs replacing.

It does not bypass any access control: it uses your own account credentials and the per-camera keys Wyze's cloud hands to your account, exactly as the Wyze app does.

### Limits of the native engine

- **Local network only.** The engine connects directly to the camera's LAN IP. Watching away from home needs a VPN into your home network (or Wyze Web View).
- **DTLS firmware required.** Cameras on very old firmware without DTLS are refused; the app explains this and suggests updating firmware.
- **Gwell-protocol models are not supported** (Wyze Cam OG, OG Telephoto 3x, Pan v4, Video Doorbell Pro) — the app offers Wyze Web View for these.
- **Battery cameras** sleep to save power and are not streamed by anything; only their cloud event clips are shown.

## 3. Model support matrix

“Engine” = go2rtc's published compatibility table. “Verified” = tested against real hardware **by this project** — currently none, see [TESTING_WITH_REAL_CAMERAS.md](TESTING_WITH_REAL_CAMERAS.md).

| Model (product_model) | Engine protocol | Native live video | Pan/tilt | Siren | Wyze Web View live | Verified here |
|---|---|---|---|---|---|---|
| Cam v2 (WYZEC1-JZ) | TUTK | Yes (DTLS fw) | — | — | Yes | No |
| Cam v3 (WYZE_CAKP2JFUS) | TUTK | Yes (DTLS fw) | — | Yes | Yes | No |
| Cam v3 Pro (HL_CAM3P) | TUTK | Yes (DTLS fw) | — | Yes | Yes | No |
| Cam v4 (HL_CAM4) | TUTK | Yes (tested by go2rtc) | — | Yes | Yes | No |
| **Cam Pan v1 (WYZECP1_JEF)** | TUTK | Yes if firmware has DTLS | Yes | — | Yes | No |
| **Cam Pan v2 (HL_PANP)** | TUTK | Yes (DTLS fw) | Yes + saved positions | Yes | Yes | No |
| **Cam Pan v3 (HL_PAN3)** | TUTK | Yes (DTLS fw) | Yes + saved positions | Yes | Yes | No |
| Cam Pan v4 | Gwell | No → Web View | — | — | — | No |
| Cam OG / OG Telephoto 3x | Gwell | No → Web View | — | — | Yes | No |
| Cam Outdoor v1/v2 (battery) | TUTK | No (sleeps) | — | v2 | Events only | No |
| Video Doorbell v1/v2 | TUTK | Yes (DTLS fw) | — | — | — | No |
| Video Doorbell Pro | Gwell | No | — | — | Events only | No |
| Floodlight v1/v2 | TUTK | Yes (DTLS fw) | — | Yes | Yes | No |

Pan v1 is the oldest model listed; whether its current firmware reports DTLS is the main open question for that camera. The app reads the `dtls` flag from Wyze and tells you if it is missing.

## 4. Controls: where each one goes

| Control | Path | Source of the command format |
|---|---|---|
| Siren on/off, restart | Wyze cloud `run_action` (`siren_on`, `siren_off`, `restart`) | wyze-sdk, docker-wyze-bridge |
| Pan/tilt (K11002), home (K11004), go to/read position (K11018/K11006) | Local P2P via `wyzectl` in the engine | docker-wyze-bridge `tutk_protocol.py` |
| Night vision (K10040/K10042), motion detection (K10200/K10202), motion tracking (K11020/K11022), pan scan (K11014/K11016) | Local P2P via `wyzectl` | docker-wyze-bridge `tutk_protocol.py` |
| Two-way audio | WebRTC microphone track → go2rtc backchannel | go2rtc |

Controls only appear when the model is known to support them, and a setting is hidden if the camera refuses to report its current value.

## 5. Recordings

- **Cloud events**: the signed `v4/device/get_event_list` endpoint the current Wyze app uses. Without a subscription Wyze records short event clips with a cool-down between them; with Cam Plus clips are longer. Clip links are signed and expire, so the list is re-fetched when you open it.
- **Local recording**: the app records the live stream from the engine (`/api/stream.mp4`) straight to disk as MP4, organised `Camera/Date/time.mp4`.
- **SD-card playback** is not available: no public or community-stable protocol for it was found in go2rtc. Recording to your computer is the supported alternative.

## Sources

- Wyze: [Creating an API Key](https://support.wyze.com/hc/en-us/articles/16129834216731-Creating-an-API-Key), [Wyze Web View compatibility](https://support.wyze.com/hc/en-us/articles/24061033508123-Which-Wyze-Cams-are-compatible-with-Wyze-Web-View), [Web View features by subscription](https://support.wyze.com/hc/en-us/articles/46197590783003-Wyze-Web-View-Features-by-Subscription-Tier)
- go2rtc Wyze source: <https://github.com/AlexxIT/go2rtc/tree/master/internal/wyze> (pinned commit in `sidecar/GO2RTC_REF`)
- docker-wyze-bridge (protocol reference): <https://github.com/mrlt8/docker-wyze-bridge>
- wyze-sdk (MFA flow reference): <https://github.com/shauntarves/wyze-sdk>
