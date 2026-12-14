import { useCallback, useEffect, useRef, useState } from 'react'
import type { Camera, ControlAction, PtzPreset } from '@shared/types'
import { useApp } from '../state'
import { Icon, Toggle } from './ui'

type Dir = { pan: 0 | 1 | 2; tilt: 0 | 1 | 2 }

/**
 * Controls for one camera. Each section only renders when the model supports it,
 * and a setting whose current value the camera refuses to report is hidden too.
 */
export function ControlsPanel({ cam }: { cam: Camera }) {
  const { showToast } = useApp()
  const c = cam.capabilities
  const [nightVision, setNightVision] = useState<number | null>(null)
  const [motionAlarm, setMotionAlarm] = useState<boolean | null>(null)
  const [tracking, setTracking] = useState<boolean | null>(null)
  const [cruise, setCruise] = useState<boolean | null>(null)
  const [presets, setPresets] = useState<PtzPreset[]>([])
  const [presetName, setPresetName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'siren' | 'restart' | null>(null)
  const moveTimer = useRef<number | undefined>(undefined)

  const run = useCallback(
    async (action: ControlAction, quiet = false) => {
      const r = await window.wyze.control(cam.mac, action)
      if (!r.ok && !quiet) showToast(r.error ?? 'Command failed')
      return r
    },
    [cam.mac, showToast]
  )

  useEffect(() => {
    let alive = true
    setNightVision(null)
    setMotionAlarm(null)
    setTracking(null)
    setCruise(null)
    if (!cam.online) return
    void (async () => {
      if (c.nightVision) {
        const r = await run({ action: 'night_vision_get' }, true)
        if (alive && r.ok && typeof r.result === 'number') setNightVision(r.result)
      }
      if (c.motionDetection) {
        const r = await run({ action: 'motion_alarm_get' }, true)
        const v = r.result as { enabled?: number } | undefined
        if (alive && r.ok && v?.enabled) setMotionAlarm(v.enabled === 1)
      }
      if (c.motionTracking) {
        const r = await run({ action: 'motion_tracking_get' }, true)
        if (alive && r.ok && typeof r.result === 'number') setTracking(r.result === 1)
      }
      if (c.panCruise) {
        const r = await run({ action: 'cruise_get' }, true)
        if (alive && r.ok && typeof r.result === 'number') setCruise(r.result === 1)
      }
    })()
    if (c.ptzPresets) void window.wyze.ptzPresets(cam.mac).then((p) => alive && setPresets(p))
    return () => {
      alive = false
    }
  }, [cam.mac, cam.online, c.nightVision, c.motionDetection, c.motionTracking, c.panCruise, c.ptzPresets, run])

  const startMove = (d: Dir) => {
    void run({ action: 'ptz_move', ...d })
    window.clearInterval(moveTimer.current)
    moveTimer.current = window.setInterval(() => void run({ action: 'ptz_move', ...d }, true), 450)
  }
  const stopMove = () => {
    if (moveTimer.current === undefined) return
    window.clearInterval(moveTimer.current)
    moveTimer.current = undefined
    void run({ action: 'ptz_move', pan: 0, tilt: 0 }, true)
  }
  useEffect(() => () => window.clearInterval(moveTimer.current), [])

  const ptzButton = (name: string, d: Dir, cls: string) => (
    <button
      className={`ptz-btn ${cls}`}
      aria-label={`Move ${name}`}
      onPointerDown={() => startMove(d)}
      onPointerUp={stopMove}
      onPointerLeave={stopMove}
    >
      <Icon name={name} />
    </button>
  )

  const savePreset = async () => {
    setBusy('preset')
    const r = await run({ action: 'ptz_position' })
    const pos = r.result as { vertical?: number; horizontal?: number } | undefined
    if (r.ok && pos && typeof pos.vertical === 'number' && typeof pos.horizontal === 'number') {
      setPresets(await window.wyze.savePtzPreset(cam.mac, { id: `p${Date.now()}`, name: presetName.trim() || `Preset ${presets.length + 1}`, vertical: pos.vertical, horizontal: pos.horizontal }))
      setPresetName('')
    } else if (r.ok) {
      showToast('The camera did not report its position.')
    }
    setBusy(null)
  }

  const anything = c.ptz || c.nightVision || c.motionDetection || c.siren || c.restart
  if (!anything) return <p className="muted">This camera has no remote controls available from the desktop.</p>

  return (
    <div className="controls">
      {!cam.online && <p className="warn">Camera is offline. Controls are unavailable until it reconnects.</p>}

      {c.ptz && (
        <section>
          <h4>Pan &amp; tilt</h4>
          <div className="ptz-pad">
            {ptzButton('up', { pan: 0, tilt: 1 }, 'up')}
            {ptzButton('left', { pan: 1, tilt: 0 }, 'left')}
            <button className="ptz-btn center" aria-label="Return to home position" onClick={() => void run({ action: 'ptz_reset' })}>
              <Icon name="home" />
            </button>
            {ptzButton('right', { pan: 2, tilt: 0 }, 'right')}
            {ptzButton('down', { pan: 0, tilt: 2 }, 'down')}
          </div>
          <p className="hint">Hold an arrow to move. Centre button returns to the home position.</p>
        </section>
      )}

      {c.ptzPresets && (
        <section>
          <h4>Positions</h4>
          <div className="presets">
            {presets.map((p) => (
              <span className="chip" key={p.id}>
                <button onClick={() => void run({ action: 'ptz_goto', vertical: p.vertical, horizontal: p.horizontal })}>{p.name}</button>
                <button aria-label={`Delete ${p.name}`} onClick={async () => setPresets(await window.wyze.deletePtzPreset(cam.mac, p.id))}>
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="row">
            <input placeholder="Name this position" value={presetName} maxLength={40} onChange={(e) => setPresetName(e.target.value)} />
            <button className="btn small" disabled={busy === 'preset' || !cam.online} onClick={() => void savePreset()}>
              Save current
            </button>
          </div>
        </section>
      )}

      {(nightVision !== null || motionAlarm !== null || tracking !== null || cruise !== null) && (
        <section>
          <h4>Camera settings</h4>
          {nightVision !== null && (
            <div className="setting-row">
              <span>Night vision</span>
              <div className="segmented">
                {[
                  [3, 'Auto'],
                  [1, 'On'],
                  [2, 'Off']
                ].map(([v, label]) => (
                  <button
                    key={v}
                    className={nightVision === v ? 'active' : ''}
                    onClick={async () => {
                      const r = await run({ action: 'night_vision_set', value: v as 1 | 2 | 3 })
                      if (r.ok) setNightVision(v as number)
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {motionAlarm !== null && (
            <div className="setting-row">
              <span>Motion detection</span>
              <Toggle
                checked={motionAlarm}
                onChange={async (v) => {
                  const r = await run({ action: 'motion_alarm_set', value: v ? 1 : 2 })
                  if (r.ok) setMotionAlarm(v)
                }}
              />
            </div>
          )}
          {tracking !== null && (
            <div className="setting-row">
              <span>Motion tracking</span>
              <Toggle
                checked={tracking}
                onChange={async (v) => {
                  const r = await run({ action: 'motion_tracking_set', value: v ? 1 : 2 })
                  if (r.ok) setTracking(v)
                }}
              />
            </div>
          )}
          {cruise !== null && (
            <div className="setting-row">
              <span>Pan scan</span>
              <Toggle
                checked={cruise}
                onChange={async (v) => {
                  const r = await run({ action: 'cruise_set', value: v ? 1 : 2 })
                  if (r.ok) setCruise(v)
                }}
              />
            </div>
          )}
        </section>
      )}

      {(c.siren || c.restart) && (
        <section>
          <h4>Actions</h4>
          {confirm ? (
            <div className="confirm">
              <span>{confirm === 'siren' ? `Sound the siren on ${cam.displayName}?` : `Restart ${cam.displayName}? Video will drop for about a minute.`}</span>
              <button
                className="btn danger small"
                onClick={async () => {
                  const r = await run(confirm === 'siren' ? { action: 'siren_on' } : { action: 'restart' })
                  if (r.ok) showToast(confirm === 'siren' ? 'Siren on' : 'Restart requested')
                  setConfirm(null)
                }}
              >
                Yes
              </button>
              <button className="btn small" onClick={() => setConfirm(null)}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="row">
              {c.siren && (
                <>
                  <button className="btn" onClick={() => setConfirm('siren')}>
                    <Icon name="siren" /> Siren
                  </button>
                  <button className="btn" onClick={() => void run({ action: 'siren_off' })}>
                    Stop siren
                  </button>
                </>
              )}
              {c.restart && (
                <button className="btn" onClick={() => setConfirm('restart')}>
                  <Icon name="power" /> Restart camera
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
