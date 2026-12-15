import { useState } from "react"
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

export default function ArchiveDriveCreate() {
  const [files, setFiles] = useState<DriveFootageItem[]>([])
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
            const view = new w.google.picker.DocsView(w.google.picker.ViewId.DOCS)
              .setIncludeFolders(true)
              .setSelectFolderEnabled(false)
              .setMimeTypes("video/*")
            const picker = new w.google.picker.PickerBuilder()
              .addView(view)
              .enableFeature(w.google.picker.Feature.MULTISELECT_ENABLED)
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

  async function create() {
    if (!files.length || busy) return
    if (!RENDER_WEBHOOK_URL) { setStatus("Render dispatch is not configured."); return }
    setBusy(true); setStatus("")
    try {
      const res = await fetch(RENDER_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          style: "numbered_archive",
          mode: "plan",
          photo_urls: [],
          video_urls: [],
          batch_id: `archive-${Date.now()}`, 
          drive_items_b64: encodeDriveItemsB64(files),
          auto_render: true,
        }),
      })
      if (!res.ok) throw new Error(`Create failed (${res.status}). Nothing was rendered.`)
      setStatus("Creating your video from the chosen files only. It will arrive in Telegram for review.")
      setFiles([])
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Create failed. Nothing was rendered.")
    } finally { setBusy(false) }
  }

  return (
    <div style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 16, padding: 20, margin: "24px 0" }}>
      <h2 style={{ margin: "0 0 8px", fontSize: 24 }}>Create a video from chosen files</h2>
      <p style={{ opacity: .75, margin: "0 0 16px", maxWidth: 760 }}>
        Choose files in Google Drive (ALL CONTENT to USE). The video uses only
        the numbered sections already measured in those exact files. Nothing
        is uploaded, re-analyzed, or taken from other footage.
      </p>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <button type="button" onClick={choose} disabled={busy}>
          Choose from Google Drive
        </button>
        <button type="button" onClick={create} disabled={busy || !files.length}>
          {busy ? "Creating..." : "Create video"}
        </button>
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
    </div>
  )
}
