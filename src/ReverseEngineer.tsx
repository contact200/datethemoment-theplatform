import { useCallback, useEffect, useRef, useState } from "react"
import { supabase } from "./lib/supabase"
import { dispatchToEngine } from "./lib/engine"
import { encodeDriveItemsB64, type DriveFootageItem } from "./lib/driveFootage"
import { openDrivePicker } from "./lib/drivePicker"
import { ensureIndexed, failedNotice } from "./lib/autoIndex"
import HoverVideo from "./HoverVideo"
import "./automations.css"
import "./recreate.css"

// Link or video in -> the engine rebuilds it as a template -> he checks it next
// to the original, changes the words, saves it under his own name, and fills it
// with his clips or photos. Saved templates also appear in Reel Generator and
// Automations.
type Template = { id: string; name: string; description: string; status: "draft" | "saved" | "hidden"; batch_id: string; created_at: string; url: string; seconds: number; shots: number; pictures: number; wide: boolean; texts: string[][]; modes: Mode[]; parts: string[]; voice: string; idea: string; sound: Sound; changes: boolean; cannot_match: string[] }
type Mode = "new" | "keep"
type Sound = "music" | "effects" | "clips"
type Follow = "look" | "graphics" | "all"
type Progress = { state: "running" | "done" | "failed"; step: number; steps: number; label: string; saved?: boolean; sample_failed?: boolean; error?: string; upload?: boolean }
type Job = { batch: string; name: string; url: string; notes?: string; follow?: Follow }
type Version = { batch: string; slugs: string[]; since: number; finished?: boolean }

const PREVIEWS = import.meta.env.VITE_SUPABASE_URL + "/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/"
const FOLLOW: Record<Follow, [string, string]> = {
  look: ["Just the look", "Same colors, pace and movement. Graphics and words are made for you, and change in every video."],
  graphics: ["The look and the graphics", "Graphics stay as close to the original as possible. Words are new in every video."],
  all: ["Everything, words too", "The original words stay on screen in every video."],
}
const SOUNDS: Record<Sound, string> = { music: "Music and effects", effects: "Effects only, I'll add a song in Instagram", clips: "My clips' own sound" }
const VOICES: Record<string, string> = { business: "My business", personal: "Me", travel: "My travel" }
const JOB_KEY = "dtm-recreate-job"
const remember = (job: Job | null) => { try { if (job) localStorage.setItem(JOB_KEY, JSON.stringify(job)); else localStorage.removeItem(JOB_KEY) } catch { /* private window */ } }
const recall = (): Job | null => { try { return JSON.parse(localStorage.getItem(JOB_KEY) || "null") } catch { return null } }

async function call(path: string, body?: unknown) {
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } }
  const r = await fetch("/.netlify/functions/" + path, { method: body ? "POST" : "GET", cache: "no-store", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token ?? "") }, body: body ? JSON.stringify(body) : undefined })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || "Something went wrong. Try again.")
  return d
}
async function files(batch: string): Promise<string[]> {
  const { data } = await supabase!.storage.from("dtm-socialmedia-video-public").list("archive-previews/" + batch, { limit: 20 })
  return (data ?? []).filter((f) => f.name.endsWith(".mp4")).map((f) => f.name.slice(0, -4))
}
function embed(url: string) {
  const ig = url.match(/instagram\.com\/(?:[\w.]+\/)?(reels?|p|tv)\/([\w-]+)/)
  if (ig) return `https://www.instagram.com/${ig[1] === "p" ? "p" : "reel"}/${ig[2]}/embed/`
  const yt = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/))([\w-]{6,})/)
  return yt ? `https://www.youtube.com/embed/${yt[1]}` : ""
}

export default function ReverseEngineer() {
  const [reference, setReference] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState("")
  const [notes, setNotes] = useState("")
  const [follow, setFollow] = useState<Follow>("look")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [job, setJob] = useState<Job | null>(recall)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const pick = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const d = await call("style-library?all=1")
      const list = (d.styles as (Template & { recreated?: boolean })[]).filter((t) => t.recreated && t.status !== "hidden").sort((a, b) => b.created_at.localeCompare(a.created_at))
      setTemplates(list)
      return list
    } catch { setTemplates((t) => t ?? []); return [] }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load() }, [load])

  const batch = job?.batch
  useEffect(() => {
    if (!batch) return
    let live = true
    const tick = async () => {
      try {
        const p: Progress = await call("recreate?batch=" + batch)
        if (!live) return
        setProgress(p)
        if (p.state === "running") return
        clearInterval(timer)
        if (p.state === "done") {
          const made = (await load()).find((t) => t.batch_id === batch)
          if (!live) return
          remember(null); setJob(null); setProgress(null)
          if (made) setOpen(made.id)
          if (p.sample_failed) setMessage("The template is ready. The sample with your footage did not finish, so pick clips below to try it.")
        }
      } catch { /* next tick */ }
    }
    const timer = setInterval(() => void tick(), 8000)
    void tick()
    return () => { live = false; clearInterval(timer) }
  }, [batch, load])

  async function start() {
    const link = reference.trim()
    if (!file && !/^https:\/\//i.test(link)) { setMessage("Paste a full video link, or upload the video."); return }
    if (file && file.size > 300 * 1024 * 1024) { setMessage("That video is over 300 MB. Use a shorter or smaller copy."); return }
    setBusy(true); setMessage(file ? "Uploading…" : "")
    try {
      let ref = link
      if (file) {
        const { data } = await supabase!.auth.getUser()
        const path = `${data.user!.id}/reference/${crypto.randomUUID()}.${(file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "")}`
        const { error } = await supabase!.storage.from("dtm-uploads").upload(path, file, { contentType: file.type || "video/mp4", upsert: false })
        if (error) throw error
        ref = "upload:" + path
      }
      const title = name.trim() || "New template"
      const d = await call("recreate", { action: "create", reference: ref, name: title, notes: notes.trim(), follow })
      const next = { batch: d.batch as string, name: title, url: file ? "" : link, notes: notes.trim(), follow }
      remember(next); setProgress(null); setJob(next); setReference(""); setFile(null); setName(""); setNotes(""); setMessage("")
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not start. Try again.") } finally { setBusy(false) }
  }

  // Back to the form with everything he typed still there.
  const retry = (withLink: boolean) => { if (!job) return; remember(null); setReference(withLink ? job.url : ""); setName(job.name); setNotes(job.notes ?? ""); setFollow(job.follow ?? "look"); setJob(null); setProgress(null) }
  const change = (id: string, patch: Partial<Template>) => setTemplates((all) => (all ?? []).map((t) => t.id === id ? { ...t, ...patch } : t).filter((t) => t.status !== "hidden"))
  const drafts = (templates ?? []).filter((t) => t.status === "draft"), saved = (templates ?? []).filter((t) => t.status === "saved")
  const current = (templates ?? []).find((t) => t.id === open)

  return <div className="auto re">
    <div className="auto-head"><h2>Reverse Engineer</h2></div>
    <p className="auto-hint">Paste a video you like. You get a template with the same cuts, text, color and movement, filled with your own clips or photos.</p>

    <section className="re-start">
      <div className="re-link">
        <label className="re-field">Video link
          <input value={file ? file.name : reference} disabled={!!file || busy} onChange={(e) => setReference(e.target.value)} placeholder="Instagram, TikTok or YouTube link" inputMode="url" /></label>
        {file ? <button type="button" className="btn is-quiet" onClick={() => setFile(null)} disabled={busy}>Remove</button>
          : <button type="button" className="btn is-quiet" onClick={() => pick.current?.click()} disabled={busy}>Upload a video</button>}
        <input ref={pick} type="file" accept="video/*" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.currentTarget.value = "" }} />
      </div>
      <div className="re-pair">
        <label className="re-field">Name<input value={name} maxLength={80} disabled={busy} onChange={(e) => setName(e.target.value)} placeholder="California postcard" /></label>
        <label className="re-field">What it's for (optional)<input value={notes} maxLength={1000} disabled={busy} onChange={(e) => setNotes(e.target.value)} placeholder="For my business, about tryouts" /></label>
      </div>
      <label className="re-field">What to keep from the original
        <select value={follow} disabled={busy} onChange={(e) => setFollow(e.target.value as Follow)}>{(Object.keys(FOLLOW) as Follow[]).map((k) => <option key={k} value={k}>{FOLLOW[k][0]}</option>)}</select>
        <span className="re-help">{FOLLOW[follow][1]}</span></label>
      <button type="button" className="btn re-go" disabled={busy || !!job} onClick={() => void start()}>{busy ? "Starting…" : "Recreate it"}</button>
      {message && <p role="status" className="auto-when">{message}</p>}
    </section>

    {job && <section className="re-job" aria-live="polite">
      <strong>{job.name}</strong>
      {progress?.state === "failed"
        ? <><p>{progress.error}</p><div className="auto-actions">
          {progress.upload && <button type="button" className="btn re-go" onClick={() => { retry(false); pick.current?.click() }}>Upload the video</button>}
          <button type="button" className="btn is-quiet" onClick={() => retry(true)}>{progress.upload ? "Try the link again" : "Try again"}</button></div></>
        : <><div className="re-bar" role="progressbar" aria-valuemin={0} aria-valuemax={progress?.steps ?? 4} aria-valuenow={progress?.step ?? 0}><i style={{ width: `${((progress?.step ?? 0) + .5) / ((progress?.steps ?? 4) + .5) * 100}%` }} /></div>
          <p>{progress?.label ?? "Waiting to start"}. You can leave this page and come back.</p></>}
    </section>}

    {current && <Detail key={current.id} t={current} onChange={(p) => change(current.id, p)} onClose={() => setOpen(null)} />}

    {templates === null ? <p className="auto-hint">Loading your templates…</p> : <>
      {drafts.length > 0 && <Shelf title="Drafts" list={drafts} open={open} onOpen={setOpen} />}
      <Shelf title="My templates" list={saved} open={open} onOpen={setOpen} empty="Nothing saved yet. Recreate a video, then save the ones you like." />
    </>}
  </div>
}

function Shelf({ title, list, open, onOpen, empty }: { title: string; list: Template[]; open: string | null; onOpen: (id: string) => void; empty?: string }) {
  return <section className="auto-section">
    <header><h3>{title}</h3>{list.length > 0 && <span className="auto-count">{list.length}</span>}</header>
    {!list.length ? <p className="auto-hint">{empty}</p> : <div className="auto-grid">{list.map((t) => <article key={t.id} className={"auto-card" + (t.id === open ? " is-on" : "")}>
      {t.batch_id ? <HoverVideo src={`${PREVIEWS}${t.batch_id}/${t.id}.mp4`} label={t.name} /> : <div className="auto-thumb auto-thumb-empty">No sample yet</div>}
      <div className="auto-body"><span className="auto-name">{t.name}</span>
        <p className="auto-when">{t.seconds} seconds, {t.pictures === 1 ? "1 shot" : `${t.pictures} shots`}</p>
        <button type="button" className="btn is-quiet" onClick={() => { onOpen(t.id); window.scrollTo({ top: 0, behavior: "smooth" }) }}>Open</button></div>
    </article>)}</div>}
  </section>
}

function Detail({ t, onChange, onClose }: { t: Template; onChange: (p: Partial<Template>) => void; onClose: () => void }) {
  const [name, setName] = useState(t.name)
  const [texts, setTexts] = useState(t.texts.map((x) => x.join("\n")))
  const [modes, setModes] = useState<Mode[]>(t.modes)
  const [voice, setVoice] = useState(t.voice)
  const [sound, setSound] = useState<Sound>(t.sound)
  const [about, setAbout] = useState("")
  const [drive, setDrive] = useState<DriveFootageItem[]>([])
  const [photos, setPhotos] = useState<File[]>([])
  const [cuts, setCuts] = useState(3)
  const [telegram, setTelegram] = useState(false)
  const [busy, setBusy] = useState("")
  const [note, setNote] = useState("")
  const [version, setVersion] = useState<Version | null>(null)
  const [failed, setFailed] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const original = embed(t.url)
  const lines = texts.map((x) => x.split("\n").map((l) => l.trim()).filter(Boolean))
  const worded = lines.some((l, i) => l.length > 0 && l.join("\n") !== t.texts[i].join("\n"))
  const total = drive.length + photos.length

  const done = version ? !!version.finished || version.slugs.length >= cuts : true
  const waiting = version && !done && !failed ? version.batch : ""
  const since = version?.since ?? 0
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(async () => {
      try {
        const slugs = await files(waiting)
        setVersion((v) => v && v.batch === waiting ? { ...v, slugs } : v)
        const s = await call("run-status?since=" + since)
        if (s.state === "failed" && !slugs.length) { setFailed(true); setNote("That version failed on GitHub. Try different clips.") }
        else if (s.state !== "running" && slugs.length) setVersion((v) => v && { ...v, finished: true })
      } catch { /* next tick */ }
    }, 10000)
    return () => clearInterval(timer)
  }, [waiting, since])

  async function edit(patch: { name?: string; status?: Template["status"]; texts?: Record<string, string[]>; modes?: Record<string, Mode>; voice?: string; sound?: Sound }, say: string) {
    setBusy("save"); setNote("")
    try {
      await call("recreate", { action: "edit", id: t.id, ...patch })
      onChange({ ...(patch.name ? { name: patch.name } : {}), ...(patch.status ? { status: patch.status } : {}), ...(patch.modes ? { modes } : {}), ...(patch.voice ? { voice: patch.voice } : {}), ...(patch.sound ? { sound: patch.sound } : {}), ...(patch.texts ? { texts: t.texts.map((x, i) => patch.texts![i] ?? x) } : {}) })
      setNote(say)
    } catch (e) { setNote(e instanceof Error ? e.message : "Could not save. Try again.") } finally { setBusy("") }
  }
  const changes = () => ({ ...(name.trim() && name.trim() !== t.name ? { name: name.trim() } : {}), ...(worded ? { texts: Object.fromEntries(lines.flatMap((l, i) => l.length ? [[String(i), l]] : [])) } : {}), ...(modes.join() !== t.modes.join() ? { modes: Object.fromEntries(modes.map((m, i) => [String(i), m])) } : {}), ...(voice !== t.voice ? { voice } : {}), ...(sound !== t.sound ? { sound } : {}) })

  async function choose() {
    try { const got = await openDrivePicker(200, true); if (got) setDrive(got) } catch (e) { setNote(e instanceof Error ? e.message : "Google Drive did not open.") }
  }
  async function make() {
    setBusy("make"); setFailed(false); setVersion(null)
    try {
      let items = drive, warning = ""
      const clips = drive.filter((f) => f.kind === "video")
      if (clips.length) {
        const r = await ensureIndexed(clips, setNote)
        const ok = new Set(r.indexed.map((f) => f.id))
        items = drive.filter((f) => f.kind === "photo" || ok.has(f.id))
        if (r.failed.length) warning = failedNotice(r.failed)
        if (!items.length && !photos.length) throw new Error(warning || "None of those clips could be read.")
      }
      const paths: string[] = []
      for (const p of photos.slice(0, 60)) {
        setNote(`Uploading photo ${paths.length + 1} of ${Math.min(photos.length, 60)}…`)
        const path = `photo-reels/${crypto.randomUUID()}.${(p.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "")}`
        const { error } = await supabase!.storage.from("dtm-uploads").upload(path, p, { contentType: p.type || "image/jpeg", upsert: false })
        if (error) throw error
        paths.push(path)
      }
      const batch = `archive-${crypto.randomUUID()}`, now = Date.now()
      // Only words he changed are fixed. The rest are written new for each version.
      const words = Object.fromEntries(lines.flatMap((l, i) => l.length && l.join("\n") !== t.texts[i].join("\n") ? [[String(i), l]] : []))
      const r = await dispatchToEngine({ style: "numbered_archive", style_name: t.id, mode: "plan", photo_urls: [], video_urls: [], batch_id: batch, drive_items_b64: items.length ? encodeDriveItemsB64(items) : "", auto_render: true, variations: cuts, diagnostic: !telegram, notes: JSON.stringify({ upload_paths: paths, texts: words, ...(about.trim() ? { about: about.trim() } : {}) }) })
      if (!r.ok) throw new Error("GitHub did not start. Nothing was made.")
      setVersion({ batch, slugs: [], since: now }); setNote(warning)
    } catch (e) { setNote(e instanceof Error ? e.message : "Could not start. Nothing was made.") } finally { setBusy("") }
  }

  return <section className="re-detail">
    <header><label className="re-name"><span>Name</span><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
      <button type="button" className="btn is-quiet" onClick={onClose}>Close</button></header>
    <div className={"re-compare" + (t.wide ? " is-wide" : "")}>
      <figure><figcaption>Original</figcaption>{original ? <iframe src={original} title="Original video" loading="lazy" allowFullScreen /> : t.url ? <a className="btn is-quiet" href={t.url} target="_blank" rel="noreferrer">Open the original</a> : <p className="auto-when">Uploaded video</p>}</figure>
      <figure><figcaption>Yours</figcaption>{t.batch_id ? <video controls playsInline preload="metadata" src={`${PREVIEWS}${t.batch_id}/${t.id}.mp4`} /> : <p className="auto-when">Make a version below to see it.</p>}</figure>
    </div>
    {t.cannot_match.length > 0 && <p className="re-gap"><b>Not matched yet:</b> {t.cannot_match.join("; ")}</p>}

    {t.texts.length > 0 && <div className="re-words"><h3>Words on screen</h3>
      {t.idea && <p className="re-help">{t.idea}</p>}
      {modes.includes("new") && <label className="re-field">Who is speaking<select value={voice} onChange={(e) => setVoice(e.target.value)}>{Object.entries(VOICES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
      {texts.map((x, i) => <div key={i} className="re-word"><label className="re-field">{t.parts[i] || (t.texts.length > 1 ? `Text ${i + 1}` : "Text")}
        <textarea rows={Math.max(1, x.split("\n").length)} value={x} onChange={(e) => setTexts((all) => all.map((v, k) => k === i ? e.target.value : v))} /></label>
        <label className="re-check"><input type="checkbox" checked={modes[i] === "new"} onChange={(e) => setModes((all) => all.map((m, k) => k === i ? (e.target.checked ? "new" : "keep") : m))} /> New words in every video</label></div>)}</div>}
    <div className="re-words"><h3>Sound</h3>
      <label className="re-field">Every video gets<select value={sound} onChange={(e) => setSound(e.target.value as Sound)}>{(Object.keys(SOUNDS) as Sound[]).map((k) => <option key={k} value={k}>{SOUNDS[k]}</option>)}</select></label>
      {t.changes && <p className="re-help">Each video from this template also gets its own look. Looks and words are never used twice.</p>}</div>
    <div className="auto-actions">
      {t.status === "draft"
        ? <button type="button" className="btn re-go" disabled={!!busy || !name.trim()} onClick={() => void edit({ ...changes(), status: "saved" }, "Saved. In about a minute it also shows in Reel Generator and Automations.")}>Save as template</button>
        : <button type="button" className="btn re-go" disabled={!!busy || !Object.keys(changes()).length} onClick={() => void edit(changes(), "Saved.")}>Save changes</button>}
      <button type="button" className="btn is-danger" disabled={!!busy} onClick={() => { if (window.confirm(`Remove "${t.name}"? Automations already using it keep working.`)) void edit({ status: "hidden" }, "") }}>{t.status === "draft" ? "Discard" : "Remove"}</button>
    </div>

    <div className="re-make"><h3>Make versions with your footage</h3>
      <div className="auto-actions">
        <button type="button" className="btn is-quiet" disabled={!!busy} onClick={() => void choose()}>Choose from Drive</button>
        <button type="button" className="btn is-quiet" disabled={!!busy} onClick={() => input.current?.click()}>Upload photos</button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { setPhotos(Array.from(e.target.files ?? [])); e.currentTarget.value = "" }} />
        <select aria-label="How many versions" value={cuts} disabled={!!busy || !!waiting} onChange={(e) => setCuts(Number(e.target.value))}><option value={1}>1 version</option><option value={3}>3 versions</option><option value={5}>5 versions</option></select>
      </div>
      <p className="auto-when">{total ? `${total} chosen. ` : ""}{t.pictures === 1 ? "Each version uses one clip. Pick several and the best fits are used." : `This one shows ${t.pictures} different pictures. With fewer, each stays on screen longer.`}</p>
      {t.modes.includes("new") && <label className="re-field">What these are about (optional)<input value={about} maxLength={300} onChange={(e) => setAbout(e.target.value)} placeholder="Fall tryouts" /></label>}
      <label className="re-check"><input type="checkbox" checked={telegram} onChange={(e) => setTelegram(e.target.checked)} /> Also send to Telegram for review</label>
      <button type="button" className="btn re-go" disabled={!!busy || !total || !!waiting} onClick={() => void make()}>{busy === "make" ? "Starting…" : waiting ? "Making…" : cuts === 1 ? "Make 1 version" : `Make ${cuts} versions`}</button>
      {version && version.slugs.length > 0 && <div className={"re-versions" + (t.wide ? " is-wide" : "")}>{version.slugs.map((s, i) => <figure key={s}><video controls playsInline preload="metadata" src={`${PREVIEWS}${version.batch}/${s}.mp4`} /><figcaption>Version {i + 1} <a href={`${PREVIEWS}${version.batch}/${s}.mp4`} target="_blank" rel="noreferrer">Open</a></figcaption></figure>)}</div>}
    </div>
    {note && <p role="status" className="re-note">{note}</p>}
  </section>
}
