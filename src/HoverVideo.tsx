import { useRef, useState } from "react"

// A still from the real video. Plays on hover, keyboard focus or tap.
export default function HoverVideo({ src, label }: { src: string; label: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [wide, setWide] = useState(false)
  const [failed, setFailed] = useState(false)
  const still = (v: HTMLVideoElement) => Math.min(1, (v.duration || 3) / 3)
  const play = () => { const v = ref.current; if (!v || !v.paused) return; v.currentTime = 0; void v.play().then(() => setPlaying(true)).catch(() => {}) }
  const stop = () => { const v = ref.current; if (!v) return; v.pause(); v.currentTime = still(v); setPlaying(false) }
  if (failed) return <div className="auto-thumb auto-thumb-empty">Preview unavailable</div>
  return (
    <div className="auto-thumb" tabIndex={0} role="button" aria-label={`${playing ? "Stop" : "Play"} preview: ${label}`}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") play() }} onPointerLeave={(e) => { if (e.pointerType === "mouse") stop() }}
      onPointerUp={(e) => { if (e.pointerType !== "mouse") { if (playing) stop(); else play() } }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (playing) stop(); else play() } }} onBlur={() => { if (playing) stop() }}>
      <video ref={ref} src={src} muted loop playsInline preload="metadata" className={wide ? "is-wide" : ""}
        onLoadedMetadata={(e) => { const v = e.currentTarget; setWide(v.videoWidth > v.videoHeight); v.currentTime = still(v) }} onError={() => setFailed(true)} />
      {!playing && <span className="auto-play" aria-hidden="true">▶</span>}
    </div>
  )
}
