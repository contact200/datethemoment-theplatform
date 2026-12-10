import { useEffect, useState } from 'react'
import { Archive, Film, Image as ImageIcon } from 'lucide-react'
import { fetchArchive, formatDuration, formatStamp, groupByDate, groupByTopic } from './lib/archive'
import type { ArchiveClip } from './lib/archive'
import { fetchContentTracker } from './lib/contentTracker'
import type { ContentTracker } from './lib/contentTracker'
import './ArchivePanel.css'

// The Archive screen — the depot. Every clip and photo the studio
// has uploaded, with the analysis the content engine recorded for
// it: what it is (scene tags), what it says (transcript), and what
// ideas it carries (topics + key lines). Grouped by upload date or
// by idea. Clips whose analysis has not been synced yet are listed
// as pending — never hidden, never substituted.

type GroupMode = 'date' | 'topic'

function ClipCard({ clip }: { clip: ArchiveClip }) {
  const meta = [
    clip.uploadedAt ? clip.uploadedAt.slice(0, 10) : '',
    formatDuration(clip.durationSeconds),
    clip.language ? 'lang ' + clip.language : '',
  ].filter(Boolean).join(' · ')
  return <article className="ca-clip">
    <div className="ca-clip-head">
      {clip.kind === 'video' ? <Film size={17} /> : <ImageIcon size={17} />}
      <strong>{clip.filename}</strong>
    </div>
    {meta && <p className="ca-meta">{meta}</p>}
    {clip.status === 'pending' && <p className="ca-note">Analysis pending — this clip is stored; its transcript and ideas land when the engine's archive sync runs.</p>}
    {clip.status === 'unavailable' && <p className="ca-note">Analysis unavailable for this clip — it is stored and usable; no transcript was produced.</p>}
    {clip.topics.length > 0 && <p><span className="ca-label">Ideas</span> {clip.topics.join(' · ')}</p>}
    {clip.tags.length > 0 && <p><span className="ca-label">What it shows</span> {clip.tags.join(' · ')}</p>}
    {clip.emotion.length > 0 && <p><span className="ca-label">Tone</span> {clip.emotion.join(' · ')}</p>}
    {clip.keyLines.length > 0 && <div className="ca-lines">
      {clip.keyLines.map((line, i) => <blockquote key={i}>
        “{line.text}” <small>{formatStamp(line.start)}</small>
      </blockquote>)}
    </div>}
    {clip.transcript.length > 0 && <details className="ca-transcript">
      <summary>Transcript</summary>
      {clip.transcript.map((seg, i) => <p key={i}>
        <small>{formatStamp(seg.start)}</small> {seg.text}
      </p>)}
    </details>}
  </article>
}

export default function ArchivePanel({ scope }: { scope: string }) {
  const [clips, setClips] = useState<ArchiveClip[]>([])
  const [mode, setMode] = useState<GroupMode>('date')
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setState('loading')
    void fetchArchive(scope).then(list => {
      if (!alive) return
      setClips(list)
      setState('ready')
    }).catch(e => {
      if (!alive) return
      setError(e instanceof Error ? e.message : String(e))
      setState('error')
    })
    return () => { alive = false }
  }, [scope])

  const [tracker, setTracker] = useState<ContentTracker | null>(null)
  useEffect(() => { void fetchContentTracker().then(setTracker) }, [])
  const groups = mode === 'date' ? groupByDate(clips) : groupByTopic(clips)

  return <section className="cs-panel ca">
    <div className="cs-heading"><h2>Archive</h2>{tracker && <p>{tracker.total_files} files / {tracker.total_segments} segments · {tracker.used_files} used · {tracker.left_files} left</p>}<Archive size={24} /></div>
    <div className="cs-options" role="group" aria-label="Group archive by">
      <button type="button" className={mode === 'date' ? 'selected' : ''} aria-pressed={mode === 'date'} onClick={() => setMode('date')}>By date</button>
      <button type="button" className={mode === 'topic' ? 'selected' : ''} aria-pressed={mode === 'topic'} onClick={() => setMode('topic')}>By idea</button>
    </div>
    {state === 'loading' && <p>Loading your archive…</p>}
    {state === 'error' && <div className="cs-error" role="alert">{error}</div>}
    {state === 'ready' && clips.length === 0 && <p>Nothing here yet. Everything you drop into Video Studio is stored and shows up here with its analysis.</p>}
    {state === 'ready' && groups.map(group => <div key={group.label} className="ca-group">
      <h3>{group.label}</h3>
      <div className="ca-clips">{group.clips.map(clip => <ClipCard key={clip.storagePath + group.label} clip={clip} />)}</div>
    </div>)}
  </section>
}
