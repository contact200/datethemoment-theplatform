import { useEffect, useMemo, useRef, useState } from "react"
import { supabase, configured } from "./lib/supabase"
import { requestDriveAccessToken } from "./lib/drivePicker"

type Section = {
  id: string
  drive_file_id: string
  source_index_id: number | null
  section_index: number | null
  start_s: number | string
  end_s: number | string
  duration_s: number | string
  kind: string
  speech_pct: number | string | null
  word_count: number | null
  speaker_count: number | null
  loudness_lufs: number | string | null
  silence_pct: number | string | null
  black_pct: number | string | null
  blur_score: number | string | null
  sharpness_score: number | string | null
  motion_score: number | string | null
  face_count: number | null
  people_count: number | null
  orientation: string | null
  width: number | null
  height: number | null
  confidence: number | string | null
  measurement_source: string; passed_for_reanalysis: boolean | null; reanalysis_status: string | null; reanalysis_dispatched_at: string | null; passed_at: string | null; overview_url: string | null
}
type CodeKey = { code: number; name: string }
type Legacy = { labels: string[]; transcript: string; segmentType: string }

const FALLBACK_CODES: CodeKey[] = [
  { code: 0, name: "Reject" }, { code: 1, name: "Standalone video" }, { code: 2, name: "B-roll only" },
  { code: 3, name: "Audio only" }, { code: 4, name: "Conversation" }, { code: 5, name: "Speech fragment" },
  { code: 6, name: "Ambient natural sound" }, { code: 7, name: "Action / highlight" }, { code: 8, name: "Establishing" },
  { code: 9, name: "Detail / close-up" }, { code: 10, name: "Transition / movement" }, { code: 11, name: "Photo / still" },
  { code: 12, name: "Text / screen" }, { code: 13, name: "Performance / music" }, { code: 14, name: "Reaction" },
]
const COLUMNS = "id,drive_file_id,source_index_id,section_index,start_s,end_s,duration_s,kind,speech_pct,word_count,speaker_count,loudness_lufs,silence_pct,black_pct,blur_score,sharpness_score,motion_score,face_count,people_count,orientation,width,height,confidence,measurement_source,passed_for_reanalysis,reanalysis_status,reanalysis_dispatched_at,passed_at,overview_url"
const BASE_KEY = "dtm-needs-analysis-total"
const PAGE = 1000

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0))
const clock = (v: unknown) => { const s = Math.max(0, Math.round(num(v))); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` }
const round1 = (v: unknown) => Math.round(num(v) * 10) / 10

function chips(s: Section): string[] {
  const out: string[] = []
  if (s.speech_pct != null) out.push(`${round1(s.speech_pct)}% speech`)
  if (s.word_count != null) out.push(`${s.word_count} words`)
  if (s.speaker_count != null) out.push(`${s.speaker_count} speakers`)
  if (s.loudness_lufs != null) out.push(`${round1(s.loudness_lufs)} LUFS`)
  if (s.silence_pct != null) out.push(`${round1(s.silence_pct)}% silence`)
  if (s.black_pct != null) out.push(`${round1(s.black_pct)}% black`)
  if (s.motion_score != null) out.push(`motion ${round1(s.motion_score)}`)
  if (s.sharpness_score != null) out.push(`sharp ${round1(s.sharpness_score)}`)
  if (s.blur_score != null) out.push(`blur ${round1(s.blur_score)}`)
  if (s.face_count != null) out.push(`${s.face_count} faces`)
  if (s.people_count != null) out.push(`${s.people_count} people`)
  if (s.width && s.height) out.push(`${s.width}×${s.height}${s.orientation ? ` ${s.orientation}` : ""}`)
  else if (s.orientation) out.push(s.orientation)
  if (s.confidence != null) out.push(`${Math.round(num(s.confidence) <= 1 ? num(s.confidence) * 100 : num(s.confidence))}% conf`)
  return out
}

function SectionPreview({ section, fileName }: { section: Section; fileName?: string }) {
  const start = num(section.start_s) ?? 0
  const end = num(section.end_s) ?? start
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [mode, setMode] = useState<"stream" | "drive">("stream")
  const [token, setToken] = useState<string | null>(null)
  const [tokenError, setTokenError] = useState("")
  const [connecting, setConnecting] = useState(false)

  useEffect(() => {
    setMode("stream")
    setTokenError("")
  }, [section.id])

  const directUrl = `https://drive.google.com/uc?export=download&confirm=t&id=${section.drive_file_id}`
  const authedUrl = token
    ? `https://www.googleapis.com/drive/v3/files/${section.drive_file_id}?alt=media&access_token=${token}`
    : ""
  const src = authedUrl || directUrl
  const previewUrl = `https://drive.google.com/file/d/${section.drive_file_id}/preview`
  const viewUrl = `https://drive.google.com/file/d/${section.drive_file_id}/view`

  function seekToStart() {
    const v = videoRef.current
    if (v && Math.abs(v.currentTime - start) > 0.5) v.currentTime = start
  }

  async function connectDrive() {
    setTokenError("")
    setConnecting(true)
    try {
      setToken(await requestDriveAccessToken())
      setMode("stream")
    } catch (e) {
      setTokenError(e instanceof Error ? e.message : "Could not connect to Drive.")
    } finally {
      setConnecting(false)
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      {mode === "stream" ? (
        <video
          key={`${section.id}-${token ? "auth" : "direct"}`}
          ref={videoRef}
          controls
          playsInline
          preload="metadata"
          src={`${src}#t=${start},${end}`}
          onLoadedMetadata={seekToStart}
          onTimeUpdate={(e) => {
            const v = e.currentTarget
            if (v.currentTime >= end) {
              v.pause()
              v.currentTime = end
            }
          }}
          onError={() => setMode("drive")}
          style={{ width: "100%", maxHeight: 360, background: "#000", borderRadius: 8 }}
        />
      ) : (
        <iframe
          title={`Preview of ${fileName ?? section.drive_file_id}`}
          src={previewUrl}
          allow="autoplay"
          style={{ width: "100%", height: 360, border: 0, borderRadius: 8, background: "#000" }}
        />
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 8, alignItems: "center" }}>
        {mode === "stream" ? (
          <button
            className="pl-btn pl-btn--ghost"
            onClick={() => {
              const v = videoRef.current
              if (!v) return
              v.currentTime = start
              void v.play()
            }}
          >
            Replay segment
          </button>
        ) : (
          <>
            <span>Direct playback failed — playing in Drive. Seek to {clock(start)}.</span>
            <button className="pl-btn pl-btn--ghost" disabled={connecting} onClick={connectDrive}>
              {connecting ? "Connecting…" : "Try with Drive sign-in"}
            </button>
            {tokenError && <span role="alert">{tokenError}</span>}
          </>
        )}
        <a href={viewUrl} target="_blank" rel="noreferrer">
          Open in Drive ↗
        </a>
      </div>
    </div>
  )
}

export default function NeedsAnalysis() {
  const [sections, setSections] = useState<Section[]>([])
  const [codes, setCodes] = useState<CodeKey[]>(FALLBACK_CODES)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [saveError, setSaveError] = useState("")
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState<Set<string>>(new Set())
  const [legacy, setLegacy] = useState<Record<number, Legacy>>({})
  const [legacyBlocked, setLegacyBlocked] = useState(false)

  useEffect(() => {
    let live = true
    ;(async () => {
      if (!configured || !supabase) { setError("Archive data is not configured."); setLoading(false); return }
      const keyRes = await supabase.from("archive_code_key").select("code,name").lte("code", 14).order("code")
      if (live && !keyRes.error && keyRes.data?.length) setCodes(keyRes.data as CodeKey[])
      const rows: Section[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error: qError } = await supabase.from("archive_sections").select(COLUMNS)
          .eq("code", 15).eq("passed_for_reanalysis", false).gt("duration_s", 1).order("drive_file_id").order("start_s").order("id").range(from, from + PAGE - 1)
        if (qError) { if (live) { setError(qError.message); setLoading(false) } return }
        rows.push(...((data ?? []) as Section[]))
        if (!data || data.length < PAGE) break
      }
      if (!live) return
      const stored = Number(localStorage.getItem(BASE_KEY) || 0)
      const base = Math.max(stored, rows.length)
      if (base !== stored) localStorage.setItem(BASE_KEY, String(base))
      setTotal(base)
      setSections(rows)
      if (rows.length) setOpen(new Set([rows[0].drive_file_id]))
      setLoading(false)
    })()
    return () => { live = false }
  }, [])

  const groups = useMemo(() => {
    const map = new Map<string, Section[]>()
    for (const s of sections) { const a = map.get(s.drive_file_id); if (a) a.push(s); else map.set(s.drive_file_id, [s]) }
    return [...map.entries()].map(([fileId, secs]) => ({
      fileId,
      secs: [...secs].sort((a, b) => num(a.start_s) - num(b.start_s)),
      seconds: secs.reduce((a, s) => a + num(s.duration_s), 0),
    }))
  }, [sections])

  const reviewed = total - sections.length
  const pct = total ? Math.min(100, Math.round((reviewed / total) * 100)) : 0

  async function loadLegacy(secs: Section[]) {
    if (legacyBlocked || !supabase) return
    const ids = secs.map(s => s.source_index_id).filter((x): x is number => x != null && legacy[x] === undefined)
    if (!ids.length) return
    const { data, error: qError } = await supabase.from("content_drive_index")
      .select("id,labels,transcript_excerpt,segment_type").in("id", ids)
    if (qError) { setLegacyBlocked(true); return }
    const next: Record<number, Legacy> = {}
    for (const r of (data ?? []) as { id: number; labels: unknown; transcript_excerpt: string | null; segment_type: string | null }[]) {
      const labels = Array.isArray(r.labels) ? r.labels.filter((x): x is string => typeof x === "string") : []
      next[r.id] = { labels, transcript: (r.transcript_excerpt ?? "").trim(), segmentType: r.segment_type ?? "" }
    }
    setLegacy(prev => ({ ...prev, ...next }))
  }

  function toggleGroup(fileId: string, secs: Section[]) {
    setOpen(prev => { const n = new Set(prev); if (n.has(fileId)) n.delete(fileId); else n.add(fileId); return n })
    void loadLegacy(secs)
  }

  async function applyVerdict(targets: Section[], code: number) {
    if (!supabase || !targets.length) return
    const ids = targets.map(s => s.id)
    setSaveError("")
    setSaving(prev => new Set([...prev, ...ids]))
    setSections(prev => prev.filter(s => !ids.includes(s.id))); focusNextVerdict(ids[ids.length - 1])
    const { data, error: uError } = await supabase.from("archive_sections").update({ code }).in("id", ids).select("id")
    setSaving(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n })
    if (uError || !data || data.length !== ids.length) {
      setSections(prev => [...prev, ...targets])
      setSaveError(uError ? `Could not save: ${uError.message}` : "Save was blocked — the verdict may not have the database permission yet. Nothing was changed.")
    }
  }

  return <section style={{ maxWidth: 1100, margin: "0 auto", padding: "28px 20px 60px" }} onKeyDown={(e) => reviewKeyDown(e, sections, (s) => void applyVerdict([s], 0), (s) => void passSection(s, { setSections, setSaving, setSaveError }))}>
    <div className="pl-kicker">NEEDS ANALYSIS</div>
    {loading && <p>Loading sections…</p>}
    {error && <p role="alert">Could not load sections: {error}</p>}
    {!loading && !error && <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 14, margin: "24px 0 14px" }}>
        {[["Reviewed", reviewed], ["Left", sections.length], ["Total", total]].map(([k, v]) => <div key={String(k)} style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 16, padding: 18 }}><div style={{ fontSize: 32, fontWeight: 800 }}>{v}</div><div style={{ opacity: .7 }}>{k}</div></div>)}
      </div>
      <div style={{ height: 8, borderRadius: 4, background: "rgba(127,127,127,.25)", overflow: "hidden", marginBottom: 22 }}>
        <div style={{ height: "100%", width: `${pct}%`, background: "#c9f072", transition: "width .3s" }} />
      </div>
      {saveError && <p role="alert" style={{ marginBottom: 14 }}>{saveError}</p>}<p style={{ opacity: .65, fontSize: 13, marginBottom: 14 }}>Hover a tile to watch its overview (press and hold on touch) · P pass · F fail · ↑ ↓ move between sections</p>
      {sections.length === 0 && <p>All caught up — nothing waiting on analysis.</p>}
      {groups.map(g => <div key={g.fileId} style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 16, marginBottom: 12, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px", flexWrap: "wrap" }}>
          <button onClick={() => toggleGroup(g.fileId, g.secs)} style={{ background: "none", border: "none", color: "inherit", font: "inherit", fontWeight: 700, cursor: "pointer", padding: 0, textAlign: "left" }}>
            {open.has(g.fileId) ? "▾" : "▸"} <span title={g.fileId}>{g.fileId.length > 26 ? `${g.fileId.slice(0, 14)}…${g.fileId.slice(-8)}` : g.fileId}</span>
          </button>
          <span style={{ opacity: .7 }}>{g.secs.length} sections · {clock(g.seconds)}</span>
          <span style={{ flex: 1 }} />
          <button onClick={() => void applyVerdict(g.secs, 0)} disabled={g.secs.some(s => saving.has(s.id))}
            style={{ background: "none", border: "1px solid rgba(127,127,127,.45)", color: "inherit", borderRadius: 999, padding: "6px 12px", cursor: "pointer", font: "inherit" }}>
            Reject all
          </button>
        </div>
        {open.has(g.fileId) && <div style={{ borderTop: "1px solid rgba(127,127,127,.25)", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 14, padding: 16 }}>
          {g.secs.map(s => {
            const leg = s.source_index_id != null ? legacy[s.source_index_id] : undefined
            const cs = chips(s)
            return <div key={s.id} style={{ display: "contents" }}>
              <div style={{ minWidth: 150 }}>
                <div style={{ fontWeight: 800 }}>{clock(s.start_s)} – {clock(s.end_s)}</div>
                <div style={{ opacity: .7, fontSize: 13 }}>{round1(s.duration_s)}s · {s.kind}{s.section_index != null ? ` · #${s.section_index}` : ""}</div>
              </div>
              <div style={{ flex: 1, minWidth: 220 }}>
                {cs.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{cs.map(c => <span key={c} style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 999, padding: "2px 9px", fontSize: 12.5 }}>{c}</span>)}</div>}
                {leg && leg.labels.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>{leg.labels.map(l => <span key={l} style={{ border: "1px dashed rgba(127,127,127,.5)", borderRadius: 999, padding: "2px 9px", fontSize: 12.5 }}>{l}</span>)}</div>}
                {leg && leg.transcript && <div style={{ opacity: .75, fontSize: 13, marginTop: 6, fontStyle: "italic" }}>“{leg.transcript.length > 220 ? `${leg.transcript.slice(0, 220)}…` : leg.transcript}”</div>}
                                    <div style={{ opacity: .5, fontSize: 12, marginTop: 4 }}>{s.measurement_source}</div>
                    {previewId === s.id && <SectionPreview section={s} />}
              </div>
                                <VerdictControls section={s} busy={saving.has(s.id)} previewId={previewId} onTogglePreview={() => setPreviewId(previewId === s.id ? null : s.id)} onFail={() => void applyVerdict([s], 0)} onPass={() => void passSection(s, { setSections, setSaving, setSaveError })} />{previewId === s.id && <div style={{ gridColumn: "1 / -1" }}><SectionPreview section={s} /></div>}
                  <select aria-label="Set code" defaultValue="" disabled={saving.has(s.id)}
                onChange={e => { const v = Number(e.target.value); if (!Number.isNaN(v)) void applyVerdict([s], v) }}
                style={{ background: "transparent", color: "inherit", border: "1px solid rgba(127,127,127,.45)", borderRadius: 10, padding: "8px 10px", font: "inherit", maxWidth: 230 }}>
                <option value="" disabled>Set code…</option>
                {codes.map(c => <option key={c.code} value={c.code}>{c.code} · {c.name}{c.code === 0 ? " (exclude)" : ""}</option>)}
              </select>
            </div>
          })}
        </div>}
      </div>)}
    </>}
  </section>
}

// Fast review: Pass sends a section back through real numbered-archive analysis.
// A passed section must never return to Needs Analysis (code 15): it is stamped
// passed_for_reanalysis before dispatch, excluded from the queue query, force-
// classified by the analyzer, and backstopped by a database trigger.
type PassContext = {
  setSections: (update: (prev: Section[]) => Section[]) => void
  setSaving: (update: (prev: Set<string>) => Set<string>) => void
  setSaveError: (message: string) => void
}
function overviewSamples(section: Section): number[] {
  const start = num(section.start_s)
  const end = num(section.end_s)
  const span = Math.max(0, end - start)
  return [0.05, 0.24, 0.43, 0.62, 0.81, 0.96].map(f => start + span * f)
}
function focusNextVerdict(removedId: string) {
  window.setTimeout(() => {
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-pass-btn]"))
    const next = buttons.find(b => b.dataset.sectionId !== removedId) ?? buttons[0]
    if (!next) return
    next.focus()
    next.scrollIntoView({ block: "nearest" })
  }, 60)
}
async function dispatchReanalysis(section: Section): Promise<void> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error("You are not signed in, so the re-analysis could not be dispatched.")
  const res = await fetch("/.netlify/functions/reanalysis-dispatch", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ section_id: section.id, drive_file_id: section.drive_file_id, start_s: num(section.start_s), end_s: num(section.end_s) }),
  })
  if (res.ok) return
  let detail = ""
  try {
    const payload = await res.json()
    detail = typeof payload?.error === "string" ? payload.error : ""
  } catch {
    detail = ""
  }
  throw new Error(detail || ("Re-analysis dispatch failed (HTTP " + res.status + ")."))
}
async function passSection(section: Section, ctx: PassContext): Promise<void> {
  ctx.setSaveError("")
  ctx.setSaving(prev => new Set(prev).add(section.id))
  try {
    const stamp = await supabase.from("archive_sections").update({ passed_for_reanalysis: true, passed_at: new Date().toISOString(), reanalysis_status: "queued" }).eq("id", section.id)
    if (stamp.error) throw new Error(stamp.error.message)
    ctx.setSections(prev => prev.filter(s => s.id !== section.id))
    focusNextVerdict(section.id)
    try {
      await dispatchReanalysis(section)
      await supabase.from("archive_sections").update({ reanalysis_status: "dispatched", reanalysis_dispatched_at: new Date().toISOString() }).eq("id", section.id)
    } catch (dispatchError) {
      await supabase.from("archive_sections").update({ passed_for_reanalysis: false, passed_at: null, reanalysis_status: "failed" }).eq("id", section.id)
      ctx.setSections(prev => [section, ...prev])
      const message = dispatchError instanceof Error ? dispatchError.message : "Re-analysis dispatch failed."
      ctx.setSaveError(message + " The section is back in the queue.")
    }
  } catch (error) {
    ctx.setSaveError(error instanceof Error ? error.message : "Could not pass this section.")
  } finally {
    ctx.setSaving(prev => new Set(Array.from(prev).filter(id => id !== section.id)))
  }
}
type ReviewKeyEvent = { key: string; target: EventTarget | null; preventDefault: () => void }
function reviewKeyDown(e: ReviewKeyEvent, sections: Section[], fail: (s: Section) => void, pass: (s: Section) => void) {
  const target = e.target as HTMLElement | null
  if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return
  const focusedId = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.sectionId : undefined
  const current = sections.find(s => s.id === focusedId) ?? sections[0]
  if (e.key === "p" || e.key === "P") {
    if (!current) return
    e.preventDefault()
    pass(current)
    return
  }
  if (e.key === "f" || e.key === "F") {
    if (!current) return
    e.preventDefault()
    fail(current)
    return
  }
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-pass-btn]"))
  if (buttons.length === 0) return
  e.preventDefault()
  const index = buttons.findIndex(b => b === document.activeElement)
  const delta = e.key === "ArrowDown" ? 1 : -1
  const nextIndex = index < 0 ? 0 : Math.min(buttons.length - 1, Math.max(0, index + delta))
  buttons[nextIndex].focus()
  buttons[nextIndex].scrollIntoView({ block: "nearest" })
}

function OverviewPreview({ section, onTogglePreview }: { section: Section; onTogglePreview: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const timerRef = useRef<number | null>(null)
  const holdRef = useRef<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [triedToken, setTriedToken] = useState(false)
  const start = num(section.start_s)
  const end = num(section.end_s)
  const directUrl = "https://drive.google.com/uc?export=download&confirm=t&id=" + section.drive_file_id
  const authedUrl = token ? "https://www.googleapis.com/drive/v3/files/" + section.drive_file_id + "?alt=media&access_token=" + token : null
  const src = section.overview_url ?? authedUrl ?? directUrl
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current)
      if (holdRef.current !== null) window.clearTimeout(holdRef.current)
    }
  }, [])
  function stop() {
    if (timerRef.current !== null) window.clearInterval(timerRef.current)
    timerRef.current = null
    if (holdRef.current !== null) window.clearTimeout(holdRef.current)
    holdRef.current = null
    setPlaying(false)
    const v = videoRef.current
    if (v) {
      v.pause()
      if (v.readyState > 0) v.currentTime = Math.min(start + 0.5, Math.max(start, end - 0.5))
    }
  }
  function playMontage() {
    const v = videoRef.current
    if (!v || timerRef.current !== null) return
    const samples = overviewSamples(section)
    let index = 0
    setPlaying(true)
    v.muted = true
    const jump = () => {
      if (!section.overview_url && v.readyState > 0) v.currentTime = samples[index % samples.length]
      index += 1
    }
    jump()
    void v.play().catch(() => undefined)
    timerRef.current = window.setInterval(jump, 800)
  }
  async function handleError() {
    if (triedToken || section.overview_url) return
    setTriedToken(true)
    try {
      setToken(await requestDriveAccessToken())
    } catch {
      setToken(null)
    }
  }
  function handleEnter(e: { pointerType: string }) {
    if (e.pointerType === "mouse") playMontage()
  }
  function handleDown(e: { pointerType: string }) {
    if (e.pointerType === "touch") holdRef.current = window.setTimeout(playMontage, 250)
  }
  function handleUp(e: { pointerType: string }) {
    if (e.pointerType !== "touch") stop()
  }
  return (
    <div
      style={{ position: "relative", width: "100%", cursor: "pointer", borderRadius: 10, overflow: "hidden", background: "#000", border: "1px solid rgba(127,127,127,.35)" }}
      onPointerEnter={handleEnter}
      onPointerLeave={stop}
      onPointerDown={handleDown}
      onPointerUp={handleUp}
      onPointerCancel={stop}
      onClick={onTogglePreview}
      title="Hover or press and hold for the overview; click for the full segment"
      aria-label="Section overview preview">
    <video
    ref={videoRef}
  src={src}
  muted
  playsInline
  preload="metadata"
  onLoadedMetadata={(e) => {
    const v = e.currentTarget
    v.currentTime = Math.min(start + 0.5, Math.max(start, end - 0.5))
  }}
  onError={() => void handleError()}
style={{ display: "block", width: "100%", aspectRatio: "9 / 16", objectFit: "cover" }}
/>
<div style={{ position: "absolute", right: 6, bottom: 6, padding: "2px 6px", fontSize: 11, color: "#fff", background: "rgba(0,0,0,.75)", borderRadius: 6 }}>
{playing ? "Playing" : clock(end - start)}
</div>
</div>
  )
  }

function VerdictControls({ section, busy, previewId, onTogglePreview, onFail, onPass }: { section: Section; busy: boolean; previewId: string | null; onTogglePreview: () => void; onFail: () => void; onPass: () => void }) {
  const open = previewId === section.id
  return (
    <div className="na-tile" style={{ position: "relative", outline: open ? "2px solid #c9f072" : "none", borderRadius: 10 }}>
      <div style={{ position: "relative" }}><OverviewPreview section={section} onTogglePreview={onTogglePreview} />
        <style>{".na-tile .na-verdict{opacity:0;transition:opacity .15s}.na-tile:hover .na-verdict,.na-tile:focus-within .na-verdict{opacity:1}@media (hover:none){.na-tile .na-verdict{opacity:1}}"}</style>
      <div className="na-verdict" style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "18px 10px 10px", display: "flex", gap: 8, background: "linear-gradient(transparent, rgba(0,0,0,.75))", borderRadius: "0 0 10px 10px" }}>
        <button type="button" data-pass-btn="true" data-section-id={section.id} disabled={busy} onClick={(e) => { e.stopPropagation(); onPass() }} aria-label="Pass this section for re-analysis" style={{ flex: 1, background: "#c9f072", color: "#1a1a1a", border: "none", borderRadius: 10, padding: "10px 12px", font: "inherit", fontWeight: 800, cursor: busy ? "wait" : "pointer" }}>Pass</button>
        <button type="button" data-fail-btn="true" data-section-id={section.id} disabled={busy} onClick={(e) => { e.stopPropagation(); onFail() }} aria-label="Fail (reject) this section" style={{ flex: 1, background: "rgba(0,0,0,.55)", color: "#fff", border: "1px solid rgba(255,255,255,.6)", borderRadius: 10, padding: "10px 12px", font: "inherit", fontWeight: 800, cursor: busy ? "wait" : "pointer" }}>Fail</button>
      </div>
    </div>
    <div style={{ fontSize: 12, opacity: .75, marginTop: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{clock(section.start_s)}–{clock(section.end_s)}</div>
    </div>
      )
      }
