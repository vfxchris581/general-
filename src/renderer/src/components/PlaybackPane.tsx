import { useEffect, useRef, useState } from 'react'
import { Icon, formatDuration } from './ui'

/** Recorded-video player with play/pause, rewind, fast-forward, speed and seeking. */
export function PlaybackPane({ src, title, actions }: { src: string | null; title: string; actions?: React.ReactNode }) {
  const video = useRef<HTMLVideoElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [rate, setRate] = useState(1)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setError(null)
    setTime(0)
    setDuration(0)
    setRate(1)
  }, [src])

  const skip = (sec: number) => {
    const v = video.current
    if (v) v.currentTime = Math.max(0, Math.min((v.duration || Infinity) - 0.1, v.currentTime + sec))
  }
  const toggle = () => {
    const v = video.current
    if (!v) return
    if (v.paused) void v.play()
    else v.pause()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!src || (e.target as HTMLElement)?.tagName === 'INPUT') return
      if (e.key === ' ') {
        e.preventDefault()
        toggle()
      } else if (e.key === 'ArrowLeft') skip(-10)
      else if (e.key === 'ArrowRight') skip(10)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!src) return <div className="playback empty-playback">Select a recording to play it here.</div>

  return (
    <div className="playback" ref={root}>
      <div className="playback-title">
        <span>{title}</span>
        <span className="spacer" />
        {actions}
      </div>
      <video
        ref={video}
        src={src}
        autoPlay
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onDurationChange={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onError={() => setError('This video could not be played. Cloud links expire after a while; reload the event list and try again.')}
      />
      {error && <p className="warn">{error}</p>}
      <div className="playback-controls">
        <button title="Back 10 s (←)" onClick={() => skip(-10)}>
          <Icon name="rewind" />
        </button>
        <button title="Play/pause (space)" onClick={toggle}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <button title="Forward 10 s (→)" onClick={() => skip(10)}>
          <Icon name="forward" />
        </button>
        <span className="time">
          {formatDuration(time * 1000)} / {formatDuration(duration * 1000)}
        </span>
        <input
          className="seek"
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(time, duration || 0)}
          onChange={(e) => {
            if (video.current) video.current.currentTime = Number(e.target.value)
          }}
        />
        <div className="segmented">
          {[1, 2, 4].map((r) => (
            <button
              key={r}
              className={rate === r ? 'active' : ''}
              onClick={() => {
                setRate(r)
                if (video.current) video.current.playbackRate = r
              }}
            >
              {r}×
            </button>
          ))}
        </div>
        <button title="Full screen" onClick={() => void root.current?.requestFullscreen()}>
          <Icon name="fullscreen" />
        </button>
      </div>
    </div>
  )
}
