import { useEffect, useState } from "react"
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

export default function ArchiveDriveCreate() {
  const [files, setFiles] = useState<DriveFootageItem[]>([])
  const [batch, setBatch] = useState<string>(() => new URLSearchParams(location.search).get("batch") || "");
  const [ready, setReady] = useState<string[]>([]);
  const [template, setTemplate] = useState<string>("auto");
  const [status, setStatus] = useState("")
  const [busy, setBusy] = useState(false)

  async function choose() {
    setStatus("")
    if (!CLIENT_ID || !API_KEY) { setStatus("Google Drive picker is not configured."); return }
    try {
      await loadScript("https://accounts.google.com/gsi/client")
      await loadScript("https://apis.google.com/js/api.js")
      const w = window as any
      const tokenClient = w.google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: "https://www.googleapis.com/auth/drive.readonly",
        callback: (resp: any) => {
          if (!resp || resp.error || !resp.access_token) {
            setStatus("Google sign-in did not finish. Try again."); return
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
                  setFiles(picked)
                  setStatus(picked.length ? "" : "No video files were chosen.")
                }
              })
              .build()
            picker.setVisible(true)
          })
        },
      })
      tokenClient.requestAccessToken({ prompt: "" })
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Could not open Google Drive.")
    }
  }

  useEffect(() => {    if (!batch) return;    let stop = false;    const slugs = TEMPLATES.map(([v]) => v).filter((v) => v !== "auto" && v !== "all_versions");    const check = async () => {      const base = import.meta.env.VITE_SUPABASE_URL as string;      const found: string[] = [];      await Promise.all(slugs.map(async (slug) => {        try { const r = await fetch(`${base}/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/${batch}/${slug}.mp4`, { method: "HEAD" }); if (r.ok) found.push(slug); } catch { /* not ready */ }      }));      if (!stop) setReady(found);    };    check();    const id = setInterval(check, 8000);    return () => { stop = true; clearInterval(id); };  }, [batch]);  async function create(seed = 0) {
    if (!files.length || busy) return
    if (!RENDER_WEBHOOK_URL) { setStatus("Render dispatch is not configured."); return }
    setBusy(true); setStatus("")
    try {
      const batchId = `archive-${crypto.randomUUID()}`; if (template === "all_versions") { setReady([]); setBatch(batchId); }
      const res = await fetch(RENDER_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          style: "numbered_archive", style_name: seed ? `${template}:${seed}` : template,
          mode: "plan",
          photo_urls: [],
          video_urls: [],
          batch_id: batchId, 
          drive_items_b64: encodeDriveItemsB64(files),
          auto_render: true,
        }),
      })
      if (!res.ok) throw new Error(`Create failed (${res.status}). Nothing was rendered.`)
      setStatus(template === "all_versions" ? "Rendering every version. Previews appear below as they finish." : "Creating your video from the chosen files only. It will arrive in Telegram for review.")
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Create failed. Nothing was rendered.")
    } finally { setBusy(false) }
  }

  return (
    <div style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 16, padding: 20, margin: "24px 0" }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <button type="button" onClick={choose} disabled={busy} style={{ background: "#14532d", color: "#fff", border: "none", borderRadius: 14, padding: "20px 34px", fontSize: 22, fontWeight: 800, cursor: "pointer", boxShadow: "0 8px 24px rgba(20,83,45,.35)" }}>
          Choose from Google Drive
        </button>
        <select aria-label="Template" value={template} onChange={(e) => setTemplate(e.target.value)} className="btn">{TEMPLATES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        <button type="button" onClick={() => create()} disabled={busy || !files.length} style={{ background: files.length ? "#111" : "transparent", color: files.length ? "#fff" : "inherit", border: "2px solid currentColor", borderRadius: 14, padding: "18px 28px", fontSize: 18, fontWeight: 700, cursor: files.length ? "pointer" : "not-allowed", opacity: files.length ? 1 : .45 }}>
          {busy ? "Creating..." : "Create video"}
        </button>
        <button type="button" onClick={() => create(Math.floor(Math.random() * 1000000) + 1)} disabled={busy || !files.length} className="btn">Shuffle</button>        </div>
      {files.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <strong>{files.length} file{files.length === 1 ? "" : "s"} chosen</strong>
          <ul style={{ margin: "8px 0 0", paddingLeft: 20 }}>
            {files.map((f) => <li key={f.id}>{f.name}</li>)}
          </ul>
        </div>
      )}
      {status && <p role="status" style={{ marginTop: 16 }}>{status}</p>}      {batch && (        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 16, marginTop: 16 }}>          {TEMPLATES.filter(([v]) => v !== "auto" && v !== "all_versions").map(([slug, label]) => {            const url = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/${batch}/${slug}.mp4`;            return (              <div key={slug}>                <strong>{label}</strong>                {ready.includes(slug) ? (<><video controls preload="metadata" src={url} style={{ width: "100%", borderRadius: 12, marginTop: 8 }} /><div><a href={url} target="_blank" rel="noreferrer">Open / download</a></div></>) : <p>Rendering…</p>}              </div>            );          })}        </div>      )}
    </div>
  )
}
