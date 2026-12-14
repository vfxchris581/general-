import { useRef, useState } from 'react'
import type { Camera, StreamQuality } from '@shared/types'
import { useApp } from '../state'
import { VideoPlayer } from './VideoPlayer'
import { Icon, StatusBadge } from './ui'

interface Props {
  cam: Camera
  quality: StreamQuality
  onExpand?: () => void
  /** Large single view: unmuted by default and shows more chrome. */
  large?: boolean
  talk?: boolean
  onVideoElement?: (v: HTMLVideoElement | null) => void
}

/** A camera's live view with status, recording indicator and quick actions. */
export function CameraTile({ cam, quality, onExpand, large = false, talk = false, onVideoElement }: Props) {
  const { settings, statusOf, recording } = useApp()
  const [muted, setMuted] = useState(large ? (settings?.startMuted ?? true) : true)
  const root = useRef<HTMLDivElement>(null)
  const isRecording = recording.some((r) => r.mac === cam.mac)
  const status = statusOf(cam)

  let body
  if (!cam.online) {
    body = (
      <div className="tile-placeholder">
        <Icon name="cameras" size={32} />
        <p>{cam.displayName} is offline</p>
      </div>
    )
  } else if (!cam.capabilities.liveNative) {
    body = (
      <div className="tile-placeholder">
        <p>{cam.supportNote ?? 'Live video is not available for this camera.'}</p>
        {cam.capabilities.webView && (
          <button className="btn small" onClick={() => void window.wyze.openWebView()}>
            <Icon name="web" /> Open in Wyze Web View
          </button>
        )}
      </div>
    )
  } else {
    body = <VideoPlayer mac={cam.mac} quality={quality} muted={muted} volume={settings?.volume ?? 0.8} talk={talk} onVideoElement={onVideoElement} />
  }

  return (
    <div className={`tile ${large ? 'large' : ''}`} ref={root} onDoubleClick={onExpand}>
      {body}
      <div className="tile-bar">
        <span className="tile-name" title={cam.modelName}>
          {cam.displayName}
        </span>
        {isRecording && <span className="rec-badge">● REC</span>}
        <StatusBadge status={status} />
        <span className="tile-actions">
          {cam.capabilities.audio && (
            <button title={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted((m) => !m)}>
              <Icon name={muted ? 'mute' : 'volume'} />
            </button>
          )}
          {onExpand && (
            <button title="Expand (double-click)" onClick={onExpand}>
              <Icon name="expand" />
            </button>
          )}
          <button title="Full screen" onClick={() => void root.current?.requestFullscreen()}>
            <Icon name="fullscreen" />
          </button>
        </span>
      </div>
    </div>
  )
}
