import { useSyncExternalStore } from "react"
import { RENDER_WEBHOOK_URL } from "./lib/engine"
import { encodeDriveItemsB64, type DriveFootageItem } from "./lib/driveFootage"

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
const API_KEY = import.meta.env.VITE_GOOGLE_PICKER_API_KEY as string | undefined
const PROJECT_NUMBER = import.meta.env.VITE_GOOGLE_CLOUD_PROJECT_NUMBER as string | undefined

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return }
    const s = document.createElement("script")
    s.src = src; s.async = true; s.defer = true
    s.onload = () => resolve()
    s.onerror = () => reject(new Error("Could not load Google sign-in."))
    document.head.appendChild(s)
  })
}

const TEMPLATES = [["auto","Auto"],["all_versions","ALL"],["highlight","Highlight"],["fast_cut","Fast Cut"],["speed_ramp","Speed Ramp"],["cinematic_slow","Cinematic Slow"],["art_of_living","Art of Living"],["city_chapter","City Chapter"],["detail","Detail"],["day_in_order","Day in Order"],["quiet_broll","Quiet B-Roll"]] as const;
const PREVIEW_SLUGS = TEMPLATES.map(([v]) => v).filter((v) => v !== "auto" && v !== "all_versions")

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
  template: string
  status: string
  busy: boolean
  dispatchedAt: number | null
}

const STORAGE_KEY = "dtm-archive-create-v1"
const BATCH_RE = /^[A-Za-z0-9._-]{1,128}$/

function loadState(): CreateState {
  const empty: CreateState = { files: [], batch: "", ready: [], template: "auto", status: "", busy: false, dispatchedAt: null }
  let saved = empty
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<CreateState>
      saved = {
        files: Array.isArray(p.files) ? p.files.filter((f) => f && typeof f.id === "string" && typeof f.name === "string") : [],
        batch: typeof p.batch === "string" && BATCH_RE.test(p.batch) ? p.batch : "",
        ready: Array.isArray(p.ready) ? p.ready.filter((s) => (PREVIEW_SLUGS as string[]).includes(s)) : [],
        template: TEMPLATES.some(([v]) => v === p.template) ? String(p.template) : "auto",
        status: typeof p.status === "string" ? p.status : "",
        busy: false,
        dispatchedAt: typeof p.dispatchedAt === "number" ? p.dispatchedAt : null,
      }
    }
  } catch { /* storage unavailable: start clean */ }
  const fromUrl = new URLSearchParams(location.search).get("batch") || ""
  if (fromUrl && BATCH_RE.test(fromUrl) && fromUrl !== saved.batch) {
    return { ...saved, batch: fromUrl, ready: [], status: "", dispatchedAt: null }
  }
  return saved
}

let state: CreateState = loadState()
const listeners = new Set<() => void>()

function setState(patch: Partial<CreateState>) {
  state = { ...state, ...patch }
  try {
    const { files, batch, ready, template, status, dispatchedAt } = state
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ files, batch, ready, template, status, dispatchedAt }))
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
  const found: string[] = []
  await Promise.all(PREVIEW_SLUGS.map(async (slug) => {
    try {
      const r = await fetch(`${base}/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/${batch}/${slug}.mp4`, { method: "HEAD" })
      if (r.ok) found.push(slug)
    } catch { /* not ready */ }
  }))
  if (state.batch !== batch) return
  const ready = PREVIEW_SLUGS.filter((s) => found.includes(s))
  if (ready.join() === state.ready.join()) return
  setState(ready.length === PREVIEW_SLUGS.length
    ? { ready, status: "Every version is ready below." }
    : { ready })
}

function syncPolling() {
  const needed = state.batch && state.ready.length < PREVIEW_SLUGS.length ? state.batch : ""
  if (needed === pollBatch) return
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = undefined
  pollBatch = needed
  if (!needed) return
  void checkPreviews(needed)
  pollTimer = setInterval(() => { void checkPreviews(needed) }, 8000)
}

syncPolling()

export default function ArchiveDriveCreate() {
  const { files, batch, ready, template, status, busy } = useSyncExternalStore(subscribe, () => state, () => state)

  async function choose() {
    if (!CLIENT_ID || !API_KEY) { setState({ status: "Google Drive picker is not configured." }); return }
    try {
      await loadScript("https://accounts.google.com/gsi/client")
      await loadScript("https://apis.google.com/js/api.js")
      const w = window as any
      const tokenClient = w.google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: "https://www.googleapis.com/auth/drive.readonly",
        callback: (resp: any) => {
          if (!resp || resp.error || !resp.access_token) {
            setState({ status: "Google sign-in did not finish. Try again." }); return
          }
          w.gapi.load("picker", () => {
            const view = new w.google.picker.DocsView()
              .setIncludeFolders(true)
              .setSelectFolderEnabled(false)
              .setMimeTypes("video/mp4,video/quicktime,application/vnd.google-apps.folder")
              .setParent("1TBy_nnpE4m9Rajekpfy3fWiVtDEWlPjM")
              .setOwnedByMe(false)
            const picker = new w.google.picker.PickerBuilder()
              .addView(view)
              .enableFeature(w.google.picker.Feature.MULTISELECT_ENABLED)
              .enableFeature(w.google.picker.Feature.SUPPORT_DRIVES)
              .setOAuthToken(resp.access_token)
              .setDeveloperKey(API_KEY)
              .setAppId(PROJECT_NUMBER || "")
              .setTitle("Choose files from ALL CONTENT to USE")
              .setCallback((data: any) => {
                if (data.action === w.google.picker.Action.PICKED) {
                  const picked = (data.docs || [])
                    .filter((d: any) => d.id && String(d.mimeType || "").startsWith("video/"))
                    .map((d: any) => ({ id: d.id, name: d.name || "Video", mimeType: d.mimeType, kind: "video" as const }))
                  if (picked.length) setState({ files: picked })
                  else setState({ status: "No video files were chosen." })
                }
              })
              .build()
            picker.setVisible(true)
          })
        },
      })
      tokenClient.requestAccessToken({ prompt: "" })
    } catch (e) {
      setState({ status: e instanceof Error ? e.message : "Could not open Google Drive." })
    }
  }

  async function create(seed = 0) {
    if (!state.files.length || state.busy) return
    if (!RENDER_WEBHOOK_URL) { setState({ status: "Render dispatch is not configured." }); return }
    const sentFiles = state.files
    const sentTemplate = state.template
    setState({ busy: true })
    try {
      const batchId = `archive-${crypto.randomUUID()}`
      const res = await fetch(RENDER_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          style: "numbered_archive", style_name: seed ? `${sentTemplate}:${seed}` : sentTemplate,
          mode: "plan",
          photo_urls: [],
          video_urls: [],
          batch_id: batchId,
          drive_items_b64: encodeDriveItemsB64(sentFiles),
          auto_render: true,
        }),
      })
      if (!res.ok) throw new Error(`Create failed (${res.status}). Nothing was rendered.`)
      // Only a dispatched render is shown as running.
      setState(sentTemplate === "all_versions"
        ? { batch: batchId, ready: [], dispatchedAt: Date.now(), status: "Rendering every version. Previews appear below as they finish." }
        : { dispatchedAt: Date.now(), status: "Sent for rendering from the chosen files only. It will arrive in Telegram for review." })
    } catch (e) {
      setState({ status: e instanceof Error ? e.message : "Create failed. Nothing was rendered." })
    } finally { setState({ busy: false }) }
  }

  function clear() {
    if (state.busy) return
    setState({ files: [], batch: "", ready: [], template: "auto", status: "", dispatchedAt: null })
  }

  return (
    <div style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 16, padding: 20, margin: "24px 0" }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <button type="button" onClick={choose} disabled={busy} style={{ background: "#14532d", color: "#fff", border: "none", borderRadius: 14, padding: "20px 34px", fontSize: 22, fontWeight: 800, cursor: "pointer", boxShadow: "0 8px 24px rgba(20,83,45,.35)" }}>
          Choose from Google Drive
        </button>
        <select aria-label="Template" value={template} onChange={(e) => setState({ template: e.target.value })} className="btn">{TEMPLATES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        <button type="button" onClick={() => create()} disabled={busy || !files.length} style={{ background: files.length ? "#111" : "transparent", color: files.length ? "#fff" : "inherit", border: "2px solid currentColor", borderRadius: 14, padding: "18px 28px", fontSize: 18, fontWeight: 700, cursor: files.length ? "pointer" : "not-allowed", opacity: files.length ? 1 : .45 }}>
          {busy ? "Creating..." : "Create video"}
        </button>
        <button type="button" onClick={() => create(Math.floor(Math.random() * 1000000) + 1)} disabled={busy || !files.length} className="btn">Shuffle</button>
        {(files.length > 0 || batch || status) && <button type="button" onClick={clear} disabled={busy} className="btn">Clear</button>}
      </div>
      {files.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <strong>{files.length} file{files.length === 1 ? "" : "s"} chosen</strong>
          <ul style={{ margin: "8px 0 0", paddingLeft: 20 }}>
            {files.map((f) => <li key={f.id}>{f.name}</li>)}
          </ul>
        </div>
      )}
      {status && <p role="status" style={{ marginTop: 16 }}>{status}</p>}
      {batch && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 16, marginTop: 16 }}>
          {TEMPLATES.filter(([v]) => v !== "auto" && v !== "all_versions").map(([slug, label]) => {
            const url = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/${batch}/${slug}.mp4`
            return (
              <div key={slug}>
                <strong>{label}</strong>
                {ready.includes(slug) ? (<><video controls preload="metadata" src={url} style={{ width: "100%", borderRadius: 12, marginTop: 8 }} /><div><a href={url} target="_blank" rel="noreferrer">Open / download</a></div></>) : <p>Rendering…</p>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
