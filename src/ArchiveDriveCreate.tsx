import { useEffect, useState, useSyncExternalStore } from "react"
import ReelFeedback from "./ReelFeedback";
import UploadCreate from "./UploadCreate";

export function fmtDateTime(v: string | number) { const d = new Date(v); const date = d.toLocaleDateString("en-US", { month: "long", day: "2-digit", year: "numeric" }); const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); return date + " · " + time; }
export function WorkingSpinner({ label = "Working…" }: { label?: string }) { return <div className="dtm-working" role="status" aria-live="polite"><span className="dtm-spinner" aria-hidden="true" /><span>{label}</span></div>; }
export function RunStatusIcon({ state }: { state: string }) { if (state === "done" || state === "success" || state === "completed") return <span className="dtm-check" role="img" aria-label="Done">✓</span>; if (state === "failed" || state === "failure" || state === "cancelled") return <span className="dtm-x" role="img" aria-label="Failed">✕</span>; return <span className="dtm-spinner dtm-spinner-sm" role="img" aria-label="Running" />; }
export async function fetchRunState(since: number): Promise<string> { try { const { data } = await supabase!.auth.getSession(); const r = await fetch("/.netlify/functions/run-status?since=" + since, { headers: { Authorization: "Bearer " + (data.session?.access_token ?? "") } }); if (!r.ok) return "running"; const d = await r.json(); return d.state || "running"; } catch { return "running"; } }


import { openDrivePicker } from "./lib/drivePicker";
import { supabase } from "./lib/supabase";
import { ensureIndexed, failedNotice } from "./lib/autoIndex";
import { dispatchToEngine } from "./lib/engine"
import { encodeDriveItemsB64, type DriveFootageItem } from "./lib/driveFootage"
import { recordRenderBatch } from "./lib/renderAgain";
import { fetchTasteProfile } from "./lib/tasteProfile";



export const TEMPLATES = [["adobe_moodboard","Adobe Moodboard"],["moodboard_nike_away","Moodboard Nike Away"],["moodboard_nike_home","Moodboard Nike Home"],["moodboard_salomon_grid","Moodboard Salomon Grid"],["moodboard_salomon_stack","Moodboard Salomon Stack"],["moodboard_nff_fragment","Moodboard NFF Fragment"],["moodboard_nff_float","Moodboard NFF Float"],["moodboard_pegasus","Moodboard Pegasus"],["moodboard_reccom","Moodboard RECCOM"],["moodboard_roughriders","Moodboard Roughriders"],["moodboard_sopka","Moodboard Sopka"],["auto","Auto"],["all_versions","ALL"],["muse","MUSE"],["muse_fast","TRAVEL"],["quote","QUOTE"],["talk","TALK"],["highlight","Highlight"],["hype","Hype"],["fast_cut","Fast Cut"],["speed_ramp","Speed Ramp"],["cinematic_slow","Cinematic Slow"],["art_of_living","Art of Living"],["city_chapter","City Chapter"],["detail","Detail"],["day_in_order","Day in Order"],["quiet_broll","Quiet B-Roll"],["youtubelong","Long Form"]] as const;
// TRAVEL (muse_fast slug kept for automation; travel alias in engine) + QUOTE ship in both dropdowns via TEMPLATES.
// Hype stays out of ALL because its combined render has diversity/overlap issues.
type LibraryStyle = { id: string; name: string; description?: string }
const TEMPLATE_SLUG_RE = /^[a-z][a-z0-9_]{1,63}$/
export const PREVIEW_SLUGS = TEMPLATES.map(([v]) => v).filter((v) => v !== "auto" && v !== "all_versions" && v !== "hype" && v !== "youtubelong" && v !== "adobe_moodboard" && !v.startsWith("moodboard_"))
// List the batch folder instead of guessing slugs: hype/auto/variations are excluded above, so uploaded Telegram renders showed as missing.
export async function listPreviewSlugs(batch: string): Promise<string[]> { try { const { data } = await supabase!.storage.from("dtm-socialmedia-video-public").list(`archive-previews/${batch}`, { limit: 100 }); return (data ?? []).filter((f) => f.name.endsWith(".mp4")).map((f) => f.name.slice(0, -4)).sort(); } catch { return []; } }

const VARIATION_COUNTS: readonly number[] = [1, 3, 5];
function expectedFor(template: string, count: number): string[] {
  if (template === "all_versions") return [...PREVIEW_SLUGS];
  return count === 1 ? [template] : Array.from({ length: count }, (_, i) => template + "-v" + (i + 1));
}
function isExpectedSlug(slug: unknown): slug is string {
  if (typeof slug !== "string") return false;
  if (TEMPLATES.some(([v]) => v === slug)) return true;
  if (slug !== "all_versions" && TEMPLATE_SLUG_RE.test(slug)) return true;
  const m = slug.match(/^(.+)-v([1-5])$/);
  return !!m && m[1] !== "all_versions" && (TEMPLATES.some(([v]) => v === m[1]) || TEMPLATE_SLUG_RE.test(m[1]));
}
function slugLabel(slug: string): string {
  const m = slug.match(/^(.+)-v([1-5])$/);
  const base = m ? m[1] : slug;
  const label = TEMPLATES.find(([v]) => v === base)?.[1] ?? slug;
  return m ? label + " " + m[2] : label;
}


// One shared store for Archive and Reel Generator. Both sections render
// this component, and switching sections unmounts it, so the chosen
// files, template and render status cannot live in component state.
// The store lives for the whole page session, keeps checking ALL
// previews while another section is open, and is mirrored to
// localStorage (selection and status metadata only, on this browser)
// so a reload restores the same view.
type CreateState = {
  files: DriveFootageItem[]
  batch: string
  ready: string[]
  expected: string[]
  unindexed: string[]
  template: string; variations: number
  status: string
  busy: boolean
  dispatchedAt: number | null
  runState: string
}

const STORAGE_KEY = "dtm-archive-create-v1"
const BATCH_RE = /^[A-Za-z0-9._-]{1,128}$/

function loadState(): CreateState {
  const empty: CreateState = { files: [], batch: "", ready: [], expected: [], unindexed: [], template: "adobe_moodboard", variations: 1, status: "", busy: false, dispatchedAt: null, runState: "" }
  let saved = empty
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<CreateState>
      saved = {
        files: Array.isArray(p.files) ? p.files.filter((f) => f && typeof f.id === "string" && typeof f.name === "string") : [],
        batch: typeof p.batch === "string" && BATCH_RE.test(p.batch) ? p.batch : "",
        ready: Array.isArray(p.ready) ? p.ready.filter(isExpectedSlug) : [],
        expected: Array.isArray(p.expected) ? p.expected.filter(isExpectedSlug) : [],
      variations: p.variations !== undefined && VARIATION_COUNTS.includes(p.variations) ? p.variations : 1,
        unindexed: Array.isArray(p.unindexed) ? p.unindexed.filter((x): x is string => typeof x === "string") : [],
        template: TEMPLATES.some(([v]) => v === p.template) || TEMPLATE_SLUG_RE.test(String(p.template || "")) ? String(p.template) : "adobe_moodboard",
        status: typeof p.status === "string" ? p.status : "",
        busy: false,
        dispatchedAt: typeof p.dispatchedAt === "number" ? p.dispatchedAt : null,
        runState: typeof (p as any).runState === "string" ? (p as any).runState : "",
      }
    }
  } catch { /* storage unavailable: start clean */ } /* Batches saved before expected was persisted: derive it from the saved template so a reload shows the right tile. */ if (saved.batch && !saved.expected.length) saved.expected = saved.template === "all_versions" ? [...PREVIEW_SLUGS] : [saved.template]
  const fromUrl = new URLSearchParams(location.search).get("batch") || ""
  if (fromUrl && BATCH_RE.test(fromUrl) && fromUrl !== saved.batch) {
    return { ...saved, batch: fromUrl, ready: [], expected: [], status: "", dispatchedAt: null, runState: "" }
  }
  return saved
}

let state: CreateState = loadState()
const listeners = new Set<() => void>()

function setState(patch: Partial<CreateState>) {
  state = { ...state, ...patch }
  try {
    const { files, batch, ready, expected, template, status, dispatchedAt, runState } = state
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ files, batch, ready, expected, template, status, dispatchedAt, runState }))
  } catch { /* storage unavailable: session state still holds */ }
  listeners.forEach((l) => l())
  syncPolling()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// ALL previews are checked here, not in the component, so they keep
// filling in while any other section is open. A version only shows
// as ready when its preview file actually exists.
let pollTimer: ReturnType<typeof setInterval> | undefined
let pollBatch = ""

async function checkPreviews(batch: string) {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
  if (!base) return
  const found: string[] = await listPreviewSlugs(batch)
    const slugs = [...new Set([...PREVIEW_SLUGS, ...state.expected])]; await Promise.all(slugs.map(async (slug) => {
    try {
      const r = await fetch(`${base}/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/${batch}/${slug}.mp4`, { method: "HEAD" })
      if (r.ok && !found.includes(slug)) found.push(slug)
    } catch { /* not ready */ }
  }))
  if (state.batch !== batch) return
  const wanted = state.expected.length ? state.expected : PREVIEW_SLUGS; const ready = [...new Set([...wanted.filter((s) => found.includes(s)), ...found])]
  if (ready.join() === state.ready.join()) return
  setState(wanted.every((s) => found.includes(s))
    ? { ready, status: "Every version is ready below." }
    : { ready })
}

function syncPolling() {
  const needed = state.batch && state.runState !== "failed" && state.ready.length < (state.expected.length || PREVIEW_SLUGS.length) ? state.batch : ""
  if (needed === pollBatch) return
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = undefined
  pollBatch = needed
  if (!needed) return
  const tick = async () => { void checkPreviews(needed); if (state.dispatchedAt) { const rs = await fetchRunState(state.dispatchedAt); if (state.batch === needed && rs !== state.runState) setState(rs === "failed" ? { runState: rs, status: "Failed." } : { runState: rs }); } };
  void tick()
  pollTimer = setInterval(() => { void tick() }, 10000)
}

syncPolling()

export default function ArchiveDriveCreate() {
  const { files, batch, ready, expected, template, status, busy } = useSyncExternalStore(subscribe, () => state, () => state)
  const [libraryStyles, setLibraryStyles] = useState<LibraryStyle[]>([])
  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        if (!supabase) return; const { data } = await supabase!.auth.getSession()
        const token = data.session?.access_token
        if (!token) return
        const r = await fetch("/.netlify/functions/style-library", { headers: { Authorization: `Bearer ${token}` } })
        if (!r.ok) return
        const body = await r.json()
        if (live && Array.isArray(body.styles)) setLibraryStyles(body.styles.filter((x: LibraryStyle) => TEMPLATE_SLUG_RE.test(x.id) && x.name))
      } catch { /* built-in templates still work */ }
    })()
    return () => { live = false }
  }, [])
  const allTemplates: readonly (readonly [string, string])[] = [...TEMPLATES, ...libraryStyles.filter((x) => !TEMPLATES.some(([v]) => v === x.id)).map((x): readonly [string, string] => [x.id, `${x.name} (Reverse-engineered)`])]


  async function choose() {
    try {
      const picked = await openDrivePicker(200);
      if (!picked) return;
      if (!picked.length) { setState({ status: "No MP4 or MOV files were chosen." }); return; }
      let unindexed: string[] = [];
      const { data, error } = await supabase!.from("archive_sections").select("drive_file_id").in("drive_file_id", picked.map((f) => f.id));
      if (!error && data) { const indexed = new Set(data.map((r: { drive_file_id: string }) => r.drive_file_id)); unindexed = picked.filter((f) => !indexed.has(f.id)).map((f) => f.name); }
      setState({ files: picked, unindexed, status: picked.length + " files" });
    } catch (e) { setState({ status: e instanceof Error ? e.message : "Google Drive picker failed." }); }
  }

  async function create(seed = 0) {
    if (!state.files.length || state.busy) return

    const sentTemplate = state.template
    // Adobe Moodboard fills moodboard TSX from the picked footage itself
    // (engine pulls frames/photos), so Archive indexing is not required.
    let sentFiles = state.files
    let ensured: { indexed: { id: string; name: string }[]; failed: { id: string; name: string; reason: string }[] } = { indexed: state.files, failed: [] }
    if (sentTemplate !== "adobe_moodboard" && !sentTemplate.startsWith("moodboard_")) {
      setState({ busy: true, status: "Working…" })
      ensured = await ensureIndexed(state.files, (msg) => setState({ status: msg }))
      if (ensured.failed.length) setState({ status: failedNotice(ensured.failed), unindexed: ensured.failed.map((f) => f.name) })
      if (!ensured.indexed.length) { setState({ busy: false }); return }
      const sentIds = new Set(ensured.indexed.map((f) => f.id))
      sentFiles = state.files.filter((f) => sentIds.has(f.id))
    }
    const sentVariations = sentTemplate === "all_versions" || sentTemplate === "youtubelong" ? 1 : state.variations
    setState({ busy: true })
    try {
      const batchId = `archive-${crypto.randomUUID()}`
      const res = await dispatchToEngine({


          style: "numbered_archive", style_name: seed ? `${sentTemplate}:${seed}` : sentTemplate,
          mode: "plan",
          photo_urls: [],
          video_urls: [],
          batch_id: batchId,
          drive_items_b64: encodeDriveItemsB64(sentFiles),
          auto_render: true,
        variations: sentVariations, diagnostic: new URLSearchParams(window.location.search).has("diagnostic"),
        notes: sentTemplate === "adobe_moodboard" || sentTemplate.startsWith("moodboard_") ? JSON.stringify({ template: sentTemplate === "adobe_moodboard" ? "adobe_moodboard" : sentTemplate.replace("moodboard_","").replace(/_/g,"-"), taste_profile: await fetchTasteProfile() }) : undefined,
      })
      if (!res.ok) throw new Error(`Create failed (${res.status}). Nothing was rendered.`)
      void recordRenderBatch({ batch_id: batchId, source: "drive", template: sentTemplate, file_ids: sentFiles.map((f) => f.id) });
      // Only a dispatched render is shown as running.
      setState({ batch: batchId, ready: [], expected: expectedFor(sentTemplate, sentVariations), variations: sentVariations, dispatchedAt: Date.now(), runState: "running", status: (ensured.failed.length ? failedNotice(ensured.failed) + " " : "") + (sentTemplate === "all_versions" ? "Rendering…" : (new URLSearchParams(window.location.search).has("diagnostic") ? "Rendering…" : "Rendering…")) })
    } catch (e) {
      setState({ status: e instanceof Error ? e.message : "Create failed. Nothing was rendered." })
    } finally { setState({ busy: false }) }
  }

  function removeFile(id: string) {
    if (state.busy) return
    const files = state.files.filter((f) => f.id !== id)
    if (files.length === state.files.length) return
    const remainingByName = new Map<string, number>()
    for (const f of files) remainingByName.set(f.name, (remainingByName.get(f.name) ?? 0) + 1)
    const unindexed: string[] = []
    for (const name of state.unindexed) {
      const left = remainingByName.get(name) ?? 0
      if (left > 0) {
        unindexed.push(name)
        remainingByName.set(name, left - 1)
      }
    }
    const status = state.status.includes("files")
      ? files.length === 0
        ? ""
        : unindexed.length > 0
          ? files.length + " files"
          : files.length + " files"
      : state.status
    setState({ files, unindexed, status })
  }

  function clear() {
    if (state.busy) return
    setState({ files: [], batch: "", ready: [], expected: [], unindexed: [], template: "adobe_moodboard", status: "", dispatchedAt: null, runState: "" })
  }

  return (
    <div style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 16, padding: 20, margin: "24px 0" }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <button type="button" onClick={choose} disabled={busy} style={{ background: "#14532d", color: "#fff", border: "none", borderRadius: 14, padding: "20px 34px", fontSize: 22, fontWeight: 800, cursor: "pointer", boxShadow: "0 8px 24px rgba(20,83,45,.35)" }}>
          Drive
        </button>
        <select aria-label="Template" value={template} onChange={(e) => setState({ template: e.target.value })} style={{ background: "#2563eb", color: "#fff", border: "3px solid #93c5fd", borderRadius: 12, padding: "14px 18px", fontSize: 16, fontWeight: 800, cursor: "pointer" }}>{allTemplates.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        <select aria-label="Variations" value={state.variations} disabled={busy || template === "all_versions" || template === "youtubelong"} onChange={(e) => setState({ variations: Number(e.target.value) })} className="btn">{VARIATION_COUNTS.map((n) => <option key={n} value={n}>{n === 1 ? "1 cut" : n + " cuts"}</option>)}</select>
        <button type="button" onClick={() => create()} disabled={busy || !files.length} style={{ background: files.length ? "#111" : "transparent", color: files.length ? "#fff" : "inherit", border: "2px solid currentColor", borderRadius: 14, padding: "18px 28px", fontSize: 18, fontWeight: 700, cursor: files.length ? "pointer" : "not-allowed", opacity: files.length ? 1 : .45 }}>
          {busy ? "Working…" : "Create"}
        </button>
        <button type="button" onClick={() => create(Math.floor(Math.random() * 1000000) + 1)} disabled={busy || !files.length} className="btn">Shuffle</button>
        {(files.length > 0 || batch || status) && <button type="button" onClick={clear} disabled={busy} className="btn">Clear</button>}
      </div>
      {files.length > 0 && (
        <details style={{ marginTop: 16 }}>
          <summary style={{ cursor: "pointer", width: "fit-content", maxWidth: "100%", padding: "8px 14px", border: "1px solid rgba(22,163,74,.55)", borderRadius: 999, background: "rgba(22,163,74,.12)", fontWeight: 700 }} aria-label="Show or hide chosen files">{files.length} files</summary>
          <ul style={{ margin: "8px 0 0", paddingLeft: 0, listStyle: "none", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(160px, 45%), 1fr))", gap: 8, maxHeight: 320, overflowY: "auto", paddingRight: 4 }}>
            {files.map((f) => (
              <li key={f.id} style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, padding: "6px 8px", border: "1px solid #e5e7eb", borderRadius: 8 }}>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={f.name}>{f.name}</span>
                <button type="button" className="btn" onClick={() => removeFile(f.id)} disabled={busy} aria-label={"Remove " + f.name} title="Remove" style={{ padding: "4px 12px", flexShrink: 0 }}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {busy ? <WorkingSpinner label="Working…" /> : batch && state.runState === "failed" ? <div className="dtm-working"><RunStatusIcon state="failed" /><span>Failed</span></div> : batch && ready.length >= (expected.length || 1) ? <div className="dtm-working"><RunStatusIcon state="done" /><span>Done</span></div> : batch ? <WorkingSpinner label="Rendering…" /> : null}
      {state.dispatchedAt && batch && <p style={{ marginTop: 12 }}>{fmtDateTime(state.dispatchedAt)}</p>}
      {status && !busy && <p role="status" style={{ marginTop: 16 }}>{status}</p>}
            <UploadCreate template={template} />
      
            {batch && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 16, marginTop: 16 }}>
          {[...new Set([...(expected.length ? expected : PREVIEW_SLUGS), ...ready])].map((slug) => { const label = slugLabel(slug);
            const url = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/${batch}/${slug}.mp4`
            return (
              <div key={slug}>
                <strong>{label}</strong>
                {ready.includes(slug) ? (<><video controls preload="metadata" src={url} style={{ width: "100%", borderRadius: 12, marginTop: 8 }} /><div><a href={url} target="_blank" rel="noreferrer">Open / download</a></div><ReelFeedback batch={batch} template={slug} /></>) : state.runState === "failed" ? <div className="dtm-working"><RunStatusIcon state="failed" /><span>Failed</span></div> : <div className="dtm-working"><span className="dtm-spinner dtm-spinner-sm" aria-hidden="true" /><span>Rendering…</span></div>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
