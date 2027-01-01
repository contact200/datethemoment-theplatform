import { useEffect, useRef, useState } from "react"
import { dispatchToEngine } from "./lib/engine"
import { encodeDriveItemsB64, type DriveFootageItem } from "./lib/driveFootage"
import { MAX_PICK, openDrivePicker } from "./lib/drivePicker"
import { ensureIndexed, failedNotice, noneLeft } from "./lib/autoIndex"
import { NotIndexed, StillIndexing } from "./IndexFiles"
import { call, madeFiles, PREVIEWS, uploadPhotos, uploadReference } from "./lib/recreate"
import "./automations.css"
import "./recreate.css"

// A style (saved template, or a new reel) + his idea in a sentence + his footage
// -> finished ads. Without an idea, the hub in the motion repo thinks of one.
type Style = { id: string; name: string; status?: string; recreated?: boolean; source?: string }
type Job = { batch: string; idea: string; style: string; versions: number; since: number; fresh: boolean }
type State = { slugs: string[]; label: string; done: boolean; error?: string }

const JOB_KEY = "dtm-ad-job", IDEA_MAX = 500
const remember = (job: Job | null) => { try { if (job) localStorage.setItem(JOB_KEY, JSON.stringify(job)); else localStorage.removeItem(JOB_KEY) } catch { /* private window */ } }
const recall = (): Job | null => { try { return JSON.parse(localStorage.getItem(JOB_KEY) || "null") } catch { return null } }

export default function CreateAd() {
  const [styles, setStyles] = useState<Style[] | null>(null)
  const [from, setFrom] = useState<"saved" | "new">("saved")
  const [style, setStyle] = useState("")
  const [link, setLink] = useState("")
  const [video, setVideo] = useState<File | null>(null)
  const [idea, setIdea] = useState("")
  const [voice, setVoice] = useState("business")
  const [drive, setDrive] = useState<DriveFootageItem[]>([])
  const [photos, setPhotos] = useState<File[]>([])
  const [versions, setVersions] = useState(3)
  const [telegram, setTelegram] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState("")
  const [job, setJob] = useState<Job | null>(recall)
  const [state, setState] = useState<State>({ slugs: [], label: "Starting", done: false })
  const videoInput = useRef<HTMLInputElement>(null), photoInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const d = await call("style-library?all=1")
        if (!live) return
        const list = (d.styles as Style[]).filter((s) => s.source === "hub" || (s.recreated && s.status !== "hidden"))
        setStyles(list); setStyle((v) => v || list[0]?.id || ""); if (!list.length) setFrom("new")
      } catch { if (live) { setStyles([]); setFrom("new") } }
    })()
    return () => { live = false }
  }, [])

  const running = job && !state.done ? job : null
  useEffect(() => {
    if (!running) return
    let live = true
    const tick = async () => {
      try {
        const slugs = await madeFiles(running.batch)
        const s = await call(running.fresh ? "recreate?batch=" + running.batch : "run-status?since=" + running.since)
        if (!live) return
        const over = s.state !== "running" || (!running.fresh && slugs.length >= running.versions), failed = over && !slugs.length
        setState({ slugs, done: over, label: running.fresh ? (s.step >= 3 ? "Making your ad" : s.label) : "Making your ad",
          error: failed ? s.error || (s.sample_failed ? "The style was saved, but the ad did not finish. Pick it under My styles and try again." : "The ad did not finish on GitHub. Nothing was sent. Try again, or use different clips.") : undefined })
      } catch { /* next tick */ }
    }
    const timer = setInterval(() => void tick(), 10000)
    void tick()
    return () => { live = false; clearInterval(timer) }
  }, [running])

  const total = drive.length + photos.length, words = idea.replace(/\s+/g, " ").trim()
  const ready = total > 0 && (from === "saved" ? !!style : !!video || /^https:\/\//i.test(link.trim()))

  async function make() {
    setBusy(true); setNote("")
    try {
      if (video && video.size > 300 * 1024 * 1024) throw new Error("That video is over 300 MB. Use a shorter or smaller copy.")
      let items = drive, warning = ""
      const clips = drive.filter((f) => f.kind === "video")
      if (clips.length) {
        const r = await ensureIndexed(clips, setNote, "ad"), ok = new Set(r.indexed.map((f) => f.id))
        items = drive.filter((f) => f.kind === "photo" || ok.has(f.id))
        if (r.failed.length) warning = failedNotice(r.failed)
        if (r.skipped.length) setDrive((all) => all.filter((f) => !r.skipped.some((x) => x.id === f.id)))
        if (!items.length && !photos.length) throw new Error(noneLeft(r))
      }
      const paths = await uploadPhotos(photos, setNote), footage = items.length ? encodeDriveItemsB64(items) : ""
      const next: Job = { batch: "", idea: words, style: styles?.find((s) => s.id === style)?.name ?? "New style", versions, since: Date.now(), fresh: from === "new" }
      if (from === "new") {
        if (video) setNote("Uploading the video…")
        const d = await call("recreate", { action: "create", reference: video ? await uploadReference(video) : link.trim(), name: words.slice(0, 40).trim() || "New ad style", notes: "", follow: "look", ad: { about: words, voice, footage, photos: paths, versions, send: telegram } })
        next.batch = d.batch
      } else {
        next.batch = `archive-${crypto.randomUUID()}`
        const r = await dispatchToEngine({ style: "numbered_archive", style_name: style, mode: "plan", photo_urls: [], video_urls: [], batch_id: next.batch, drive_items_b64: footage, auto_render: true, variations: versions, diagnostic: !telegram, notes: JSON.stringify({ upload_paths: paths, about: words, voice }) })
        if (!r.ok) throw new Error("GitHub did not start. Nothing was made.")
      }
      remember(next); setState({ slugs: [], label: "Starting", done: false }); setJob(next); setNote(warning)
    } catch (e) { setNote(e instanceof Error ? e.message : "Could not start. Nothing was made.") } finally { setBusy(false) }
  }
  const clear = () => { remember(null); setJob(null) }

  return <div className="auto re">
    <div className="auto-head"><h2>Create an Ad</h2></div>
    <p className="auto-hint">Pick a style, say what the ad is about, and add your footage. No idea yet? Leave it empty and you get one.</p>

    {job && <section className="re-job" aria-live="polite">
      <strong>{job.idea || `A new idea in ${job.style}`}</strong>
      {!state.done && <p>{state.label}. {state.slugs.length > 0 ? `${state.slugs.length} of ${job.versions} ready. ` : ""}You can leave this page and come back.</p>}
      {state.error && <p>{state.error}</p>}
      {state.slugs.length > 0 && <div className="re-versions">{state.slugs.map((s, i) => <figure key={s}><video controls playsInline preload="metadata" src={`${PREVIEWS}${job.batch}/${s}.mp4`} /><figcaption>Version {i + 1} <a href={`${PREVIEWS}${job.batch}/${s}.mp4`} target="_blank" rel="noreferrer">Open</a></figcaption></figure>)}</div>}
      {state.done && <button type="button" className="btn is-quiet" onClick={clear}>{state.error ? "Cancel request" : "Clear"}</button>}
    </section>}

    <section className="re-start">
      <label className="re-field">What is it about? (optional)
        <textarea rows={3} maxLength={IDEA_MAX} value={idea} disabled={busy} onChange={(e) => setIdea(e.target.value)} placeholder="New Year deal: the first 10 sports orgs to sign up get 3 months free" />
        <span className="re-help">Offers, prices and dates appear exactly as you write them.</span></label>

      <label className="re-field">Style
        <select value={from === "new" ? "+new" : style} disabled={busy || styles === null} onChange={(e) => { if (e.target.value === "+new") setFrom("new"); else { setFrom("saved"); setStyle(e.target.value) } }}>
          {styles === null && <option value="">Loading your styles…</option>}
          {(styles ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="+new">Use a new video as the style</option>
        </select></label>
      {from === "new" && <div className="re-link">
        <label className="re-field">Video link<input value={video ? video.name : link} disabled={!!video || busy} onChange={(e) => setLink(e.target.value)} placeholder="Instagram, TikTok or YouTube link" inputMode="url" /></label>
        {video ? <button type="button" className="btn is-quiet" disabled={busy} onClick={() => setVideo(null)}>Remove</button> : <button type="button" className="btn is-quiet" disabled={busy} onClick={() => videoInput.current?.click()}>Upload a video</button>}
        <input ref={videoInput} type="file" accept="video/*" hidden onChange={(e) => { setVideo(e.target.files?.[0] ?? null); e.currentTarget.value = "" }} />
      </div>}

      <label className="re-field">Speaking as
        <select value={voice} disabled={busy} onChange={(e) => setVoice(e.target.value)}><option value="business">My business</option><option value="personal">Me</option><option value="travel">My travel</option></select></label>

      <div className="re-field"><span>Your footage</span>
        <div className="auto-actions">
          <button type="button" className="btn is-quiet" disabled={busy} onClick={() => void (async () => { try { const got = await openDrivePicker(MAX_PICK, "both"); if (got) setDrive(got) } catch (e) { setNote(e instanceof Error ? e.message : "Google Drive did not open.") } })()}>Choose from Drive</button>
          <button type="button" className="btn is-quiet" disabled={busy} onClick={() => photoInput.current?.click()}>Upload photos</button>
          <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { setPhotos(Array.from(e.target.files ?? [])); e.currentTarget.value = "" }} />
          <select aria-label="How many versions" value={versions} disabled={busy} onChange={(e) => setVersions(Number(e.target.value))}><option value={1}>1 version</option><option value={3}>3 versions</option><option value={5}>5 versions</option></select>
        </div>
        <span className="re-help">{total ? `${total} chosen.` : "Around 10 to 20 clips or photos work best."}</span></div>
      {busy ? <StillIndexing id="ad" /> : <NotIndexed footage={drive} onRemove={(ids) => setDrive((all) => all.filter((f) => !ids.includes(f.id)))} />}
      <label className="re-check"><input type="checkbox" checked={telegram} onChange={(e) => setTelegram(e.target.checked)} /> Also send to Telegram for review</label>
      <button type="button" className="btn re-go" disabled={busy || !ready || !!running} onClick={() => void make()}>{busy ? "Starting…" : running ? "Making…" : versions === 1 ? "Make my ad" : `Make ${versions} ads`}</button>
      {note && <p role="status" className="re-note">{note}</p>}
    </section>
  </div>
}
