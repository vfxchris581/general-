import { useEffect, useId, useRef, useState } from 'react'
import type { StreamQuality } from '@shared/types'
import { defineWyzeVideo, type PlayerPhase, type WyzeVideo } from '../player/wyzeVideo'
import { useApp } from '../state'

defineWyzeVideo()

interface Props {
  mac: string
  quality: StreamQuality
  muted: boolean
  volume: number
  /** Enables the microphone (two-way audio) on this connection. */
  talk?: boolean
  onVideoElement?: (video: HTMLVideoElement | null) => void
}

/** Live view of one camera, streamed from the local engine. Reconnects automatically. */
export function VideoPlayer({ mac, quality, muted, volume, talk = false, onVideoElement }: Props) {
  const id = useId()
  const host = useRef<HTMLDivElement>(null)
  const el = useRef<WyzeVideo | null>(null)
  const { sidecar, reportPhase } = useApp()
  const [phase, setPhase] = useState<PlayerPhase>('connecting')
  const [message, setMessage] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const engineUp = sidecar.state === 'running'

  // Keep the latest audio settings available to the effect below without restarting the stream.
  const audio = useRef({ muted, volume })
  audio.current = { muted, volume }

  useEffect(() => {
    if (!engineUp) {
      setPhase('connecting')
      setMessage(sidecar.message ?? 'Waiting for the streaming engine…')
      return
    }
    let cancelled = false
    let retry: number | undefined
    setPhase('connecting')
    setMessage(null)
    reportPhase(id, mac, 'connecting')

    void window.wyze.streamEndpoint(mac, quality).then((r) => {
      if (cancelled || !host.current) return
      if (!r.ok) {
        setPhase('error')
        setMessage(r.error)
        reportPhase(id, mac, 'error')
        retry = window.setTimeout(() => setAttempt((a) => a + 1), 10_000)
        return
      }
      const video = document.createElement('wyze-video') as WyzeVideo
      video.media = talk ? 'video,audio,microphone' : 'video,audio'
      video.className = 'player-video'
      video.addEventListener('phase', (e) => {
        const { phase: p, message: m } = (e as CustomEvent<{ phase: PlayerPhase; message?: string }>).detail
        setPhase(p)
        setMessage(p === 'error' ? (m ?? 'Stream error') : null)
        reportPhase(id, mac, p)
        if (video.video) {
          video.video.muted = audio.current.muted
          video.video.volume = audio.current.volume
        }
      })
      host.current.appendChild(video)
      video.src = r.endpoint.wsUrl
      el.current = video
      if (video.video) {
        video.video.muted = audio.current.muted
        video.video.volume = audio.current.volume
      }
      onVideoElement?.(video.video)
    })

    return () => {
      cancelled = true
      if (retry) window.clearTimeout(retry)
      const v = el.current
      el.current = null
      if (v) {
        v.ondisconnect()
        v.remove()
      }
      onVideoElement?.(null)
      reportPhase(id, mac, null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mac, quality, talk, engineUp, attempt])

  useEffect(() => {
    const v = el.current?.video
    if (v) {
      v.muted = muted
      v.volume = volume
    }
  }, [muted, volume])

  return (
    <div className="player">
      <div className="player-host" ref={host} />
      {phase !== 'streaming' && (
        <div className={`player-overlay ${phase}`}>
          {phase === 'connecting' && <div className="spinner" />}
          <div className="player-msg">{message ?? (phase === 'connecting' ? 'Connecting…' : 'Stream error')}</div>
          {phase === 'error' && (
            <button className="btn small" onClick={() => setAttempt((a) => a + 1)}>
              Retry now
            </button>
          )}
        </div>
      )}
    </div>
  )
}
