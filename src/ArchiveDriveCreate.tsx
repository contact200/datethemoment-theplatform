import { useSyncExternalStore } from "react"
import ReelFeedback from "./ReelFeedback";
import HoverVideo from "./HoverVideo";
import { clock, dayWord } from "./lib/time";

export function WorkingSpinner({ label = "Working…" }: { label?: string }) { return <div className="dtm-working" role="status" aria-live="polite"><span className="dtm-spinner" aria-hidden="true" /><span>{label}</span></div>; }
export function RunStatusIcon({ state }: { state: string }) { if (state === "done" || state === "success" || state === "completed") return <span className="dtm-check" role="img" aria-label="Done">✓</span>; if (state === "failed" || state === "failure" || state === "cancelled") return <span className="dtm-x" role="img" aria-label="Failed">✕</span>; return <span className="dtm-spinner dtm-spinner-sm" role="img" aria-label="Running" />; }
export async function fetchRunState(since: number): Promise<string> { try { const { data } = await supabase!.auth.getSession(); const r = await fetch("/.netlify/functions/run-status?since=" + since, { headers: { Authorization: "Bearer " + (data.session?.access_token ?? "") } }); if (!r.ok) return "running"; const d = await r.json(); return d.state || "running"; } catch { return "running"; } }


import { supabase } from "./lib/supabase";
import { ensureIndexed, failedNotice, noneLeft } from "./lib/autoIndex";
import { StillIndexing } from "./IndexFiles";
import { dispatchToEngine } from "./lib/engine"
import { encodeDriveItemsB64, type DriveFootageItem } from "./lib/driveFootage"
import { recordRenderBatch } from "./lib/renderAgain";
import { fetchTasteProfile } from "./lib/tasteProfile";



export const TEMPLATES = [["adobe_moodboard","Adobe Moodboard"],["moodboard_nike_away","Moodboard Nike Away"],["moodboard_nike_home","Moodboard Nike Home"],["moodboard_salomon_grid","Moodboard Salomon Grid"],["moodboard_salomon_stack","Moodboard Salomon Stack"],["moodboard_nff_fragment","Moodboard NFF Fragment"],["moodboard_nff_float","Moodboard NFF Float"],["moodboard_pegasus","Moodboard Pegasus"],["moodboard_reccom","Moodboard RECCOM"],["moodboard_roughriders","Moodboard Roughriders"],["moodboard_sopka","Moodboard Sopka"],["auto","Auto"],["all_versions","ALL"],["muse","MUSE"],["muse_fast","TRAVEL"],["quote","QUOTE"],["talk","TALK"],["highlight","Highlight"],["hype","Hype"],["fast_cut","Fast Cut"],["speed_ramp","Speed Ramp"],["cinematic_slow","Cinematic Slow"],["art_of_living","Art of Living"],["city_chapter","City Chapter"],["detail","Detail"],["day_in_order","Day in Order"],["quiet_broll","Quiet B-Roll"],["youtubelong","Long Form"]] as const;
// TRAVEL (muse_fast slug kept for automation; travel alias in engine) + QUOTE ship in both dropdowns via TEMPLATES.
// Hype stays out of ALL because its combined render has diversity/overlap issues.
const TEMPLATE_SLUG_RE = /^[a-z][a-z0-9_]{1,63}$/
export const PREVIEW_SLUGS = TEMPLATES.map(([v]) => v).filter((v) => v !== "auto" && v !== "all_versions" && v !== "hype" && v !== "youtubelong" && v !== "adobe_moodboard" && !v.startsWith("moodboard_"))
// List the batch folder instead of guessing slugs: hype/auto/variations are excluded above, so uploaded Telegram renders showed as missing.
export async function listPreviewSlugs(batch: string): Promise<string[]> { try { const { data } = await supabase!.storage.from("dtm-socialmedia-video-public").list(`archive-previews/${batch}`, { limit: 100 }); return (data ?? []).filter((f) => f.name.endsWith(".mp4")).map((f) => f.name.slice(0, -4)).sort(); } catch { return []; } }

export const VARIATION_COUNTS: readonly number[] = [1, 3, 5];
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


// One shared store for videos made once from Automations. Switching sections
// unmounts the page, so the chosen files, template and render status cannot
// live in component state.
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

// Automations' "Just once": the same render this page always made, without a timer.
export type OneOff = { files: DriveFootageItem[]; template: string; variations: number }
export const lastOneOff = (): OneOff => ({ files: state.files, template: state.template, variations: state.variations })
export const useOneOffBusy = () => useSyncExternalStore(subscribe, () => state.busy, () => state.busy)
export function makeOnce(job: OneOff) { if (state.busy) return; setState({ ...job, unindexed: [] }); void create() }

// Moodboards read the picked footage directly, so they never wait for indexing.
export const needsIndex = (template: string) => template !== "adobe_moodboard" && !template.startsWith("moodboard_")

async function create(seed = 0) {
  if (!state.files.length || state.busy) return

  const sentTemplate = state.template
  // Adobe Moodboard fills moodboard TSX from the picked footage itself
  // (engine pulls frames/photos), so Archive indexing is not required.
  let sentFiles = state.files
  let ensured: { indexed: { id: string; name: string }[]; failed: { id: string; name: string; reason: string }[] } = { indexed: state.files, failed: [] }
  if (needsIndex(sentTemplate)) {
    setState({ busy: true, status: "Working…" })
    const checked = await ensureIndexed(state.files, (msg) => setState({ status: msg }), "once")
    ensured = checked
    if (ensured.failed.length) setState({ status: failedNotice(ensured.failed), unindexed: ensured.failed.map((f) => f.name) })
    if (!ensured.indexed.length) { setState({ busy: false, status: noneLeft(checked) }); return }
    // Skipped clips leave the selection, so "Make a different cut" does not wait for them again.
    if (checked.skipped.length) setState({ files: state.files.filter((f) => !checked.skipped.some((x) => x.id === f.id)) })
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

// Progress and finished videos of the latest one-off.
export function OneOffResult({ nameOf }: { nameOf: (id: string) => string }) {
  const { batch, ready, expected, template, status, busy, files, runState, dispatchedAt } = useSyncExternalStore(subscribe, () => state, () => state)
  if (!busy && !batch && !status) return null
  const failed = runState === "failed", finished = !!batch && ready.length >= (expected.length || 1)
  const label = (slug: string) => { const m = slug.match(/^(.+)-v([1-5])$/); return m ? `${nameOf(m[1])} ${m[2]}` : nameOf(slug) }
  const clear = () => setState({ batch: "", ready: [], expected: [], unindexed: [], status: "", dispatchedAt: null, runState: "" })
  return (
    <section className="auto-section" aria-label="Made once">
      <header><h3>Made once</h3>{batch && <span className="auto-count">{ready.length} of {expected.length || 1} ready</span>}</header>
      <p className="auto-when">{nameOf(template)}{files.length > 0 && `, ${files.length} ${files.length === 1 ? "file" : "files"}`}{dispatchedAt && batch ? <>, started <b>{clock(dispatchedAt)}</b>{dayWord(dispatchedAt) ? " " + dayWord(dispatchedAt) : ""}</> : null}</p>
      {busy ? <WorkingSpinner label={status || "Working…"} /> : batch && !finished && !failed ? <WorkingSpinner label="Rendering. You can leave this page and come back." /> : null}
      {busy && <StillIndexing id="once" />}
      {!busy && failed && !finished && <p role="status">The render failed on GitHub. Try again, or use different clips.</p>}
      {!busy && status && !/^(Rendering…|Failed\.|Every version is ready below\.)$/.test(status) && <p role="status">{status}</p>}
      {batch && ready.length > 0 && <div className="auto-grid">{ready.map((slug) => {
        const url = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/${batch}/${slug}.mp4`
        return <article key={slug} className="auto-card"><HoverVideo src={url} label={label(slug)} />
          <div className="auto-body"><div className="auto-name">{label(slug)}</div>
            <div className="auto-actions"><a className="btn is-quiet" href={url} target="_blank" rel="noreferrer">Open</a></div>
            <details className="auto-review"><summary>Approve or reject</summary><ReelFeedback batch={batch} template={slug} /></details></div></article>
      })}</div>}
      {!busy && <div className="auto-actions auto-once">
        {files.length > 0 && (finished || failed) && <button type="button" className="btn is-quiet" onClick={() => void create(Math.floor(Math.random() * 1000000) + 1)}>Make a different cut</button>}
        <button type="button" className="btn is-quiet" onClick={clear}>{batch && !finished && !failed ? "Hide" : "Clear"}</button></div>}
    </section>
  )
}
