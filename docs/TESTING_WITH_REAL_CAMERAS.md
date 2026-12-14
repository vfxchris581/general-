# Testing with real Wyze cameras

**Status: nothing below has been verified against a real Wyze camera yet.** The code was built and unit-tested without hardware. Per the project rules, no feature counts as working until it passes this checklist on a real camera. Please record results (model, firmware, OS, pass/fail, log excerpt) in a GitHub issue or in the table at the bottom.

Logs: Settings → About → **Show log file**. Secrets are redacted automatically. Set the environment variable `WYZE_DEBUG=1` to also print the log to the terminal.

## 1. Sign-in
- [ ] Sign in with email, password, API Key ID, API Key → cameras appear.
- [ ] Account with authenticator-app 2FA → code prompt → signed in.
- [ ] Account with SMS 2FA → “Text me a code” → signed in.
- [ ] Wrong password / wrong API key show clear errors.
- [ ] Quit and relaunch with “Keep me signed in” → no login prompt.
- [ ] Sign out → relaunch → login prompt; `account.json` holds only an encrypted blob.

## 2. Discovery
- [ ] Every camera on the account is listed with the right model name and online/offline state.
- [ ] Rename, hide, show and per-camera alert toggles persist across restarts.
- [ ] Unplug a camera → it shows Offline within about 2 minutes.

## 3. Live video (most important)
For each camera model:
- [ ] Live Cameras view → Connecting → Streaming within ~5 s on the same LAN.
- [ ] HD/SD switch works.
- [ ] Audio plays when unmuted; volume works.
- [ ] Full screen works.
- [ ] Unplug the camera's power for 30 s and restore → stream reconnects by itself.
- [ ] Kill the `wyze-core` process → app restarts it and streams resume.
- [ ] 8-hour continuous stream: memory and CPU stay flat (Activity Monitor / Task Manager).

## 4. Dashboard
- [ ] 1, 2, 4, 8 and 16 layouts render; drag to swap; double-click expands; Esc returns.
- [ ] Save a layout, restart, layout is restored.
- [ ] 4 cameras at SD: note CPU % and that hardware decoding is used (`chrome://gpu` equivalent not available; check CPU).

## 5. Pan cameras
- [ ] Hold each arrow → camera moves; release → stops.
- [ ] Home button returns to home position.
- [ ] Pan v2/v3: save a position, move away, tap the saved position → camera returns.
- [ ] Night vision Auto/On/Off changes the picture.
- [ ] Motion detection, motion tracking and pan scan toggles reflect the Wyze app.
- [ ] Siren (Pan v2/v3) sounds and stops. Restart reboots the camera.
- [ ] Talk: speech is heard from the camera speaker.

## 6. Recordings and alerts
- [ ] Today's cloud events load with thumbnails; clips play; ←/→ skip 10 s; 2×/4× speed.
- [ ] Save an event clip → appears under “Saved on this computer”.
- [ ] Record a live stream for 2 minutes → MP4 plays in the app and in QuickTime/Films & TV.
- [ ] Walk in front of a camera → desktop notification within the poll interval; history entry appears.

## Results

| Date | Model | Firmware | OS | Section | Result | Notes |
|---|---|---|---|---|---|---|
| | | | | | | |
