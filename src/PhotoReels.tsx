import { useEffect, useRef, useState } from "react"
import { openDrivePicker } from "./lib/drivePicker"
import { supabase } from "./lib/supabase"
import { dispatchToEngine } from "./lib/engine"
import { encodeDriveItemsB64, type DriveFootageItem } from "./lib/driveFootage"
import { recordRenderBatch } from "./lib/renderAgain"
import { fetchTasteProfile } from "./lib/tasteProfile"

// Photos 2 Reels (Mati 2026-12-28): still action photos -> vertical reel.
// One step: add photos (upload, Drive, or URLs), tap Create.
// Every render is a different style: the engine shuffles music seed
// (futty lanes), scene order, treatments and grade per render.
// No words pop up. Finished reel previews here + Telegram review.
export default function PhotoReels() {
  const [drive, setDrive] = useState<DriveFootageItem[]>([])
  const [urls, setUrls] = useState("")
  const [variations, setVariations] = useState(1)
  const [template, setTemplate] = useState("adobe_moodboard")
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("")
  const [batch, setBatch] = useState("")
  const [ready, setReady] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploads, setUploads] = useState<File[]>([])

  const urlList = urls.split(/[\s,]+/).map((u) => u.trim()).filter((u) => /^https?:\/\//.test(u)).slice(0, 100)
  const total = drive.length + uploads.length + urlList.length

  useEffect(() => {
    if (!batch || ready) return
    const t = setInterval(async () => {
      try {
        const { data } = await supabase!.storage.from("dtm-socialmedia-video-public").list(`archive-previews/${batch}`, { limit: 20 })
        if ((data ?? []).some((f) => f.name.endsWith(".mp4"))) setReady(true)
      } catch { /* keep polling */ }
    }, 8000)
    return () => clearInterval(t)
  }, [batch, ready])

  async function chooseDrive() {
    try {
      const picked = await openDrivePicker(40, "photos")
      if (!picked) return
      const photos = picked.filter((f) => f.kind === "photo")
      setDrive(photos)
      setStatus(photos.length ? photos.length + " photo(s) chosen from Drive." : "No photos were chosen.")
    } catch (e) { setStatus(e instanceof Error ? e.message : "Google Drive picker failed.") }
  }

  async function create() {
    if (busy || total < 3) { if (total < 3) setStatus("Add at least 3 action photos first."); return }
    setBusy(true); setReady(false)
    try {
      const uploadPaths: string[] = []
      for (const file of uploads.slice(0, 20)) {
        const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"
        const path = `photo-reels/${crypto.randomUUID()}.${ext}`
        const { error } = await supabase!.storage.from("dtm-uploads").upload(path, file, { contentType: file.type || "image/jpeg", upsert: false })
        if (error) throw error
        uploadPaths.push(path)
      }
      const batchId = `archive-${crypto.randomUUID()}`
      const taste = await fetchTasteProfile()
      const notes = JSON.stringify({ photo_urls: urlList, upload_paths: uploadPaths, taste_profile: taste, template })
      const res = await dispatchToEngine({
        style: "numbered_archive", style_name: "action_photo", mode: "plan",
        photo_urls: [], video_urls: [], batch_id: batchId,
        drive_items_b64: encodeDriveItemsB64(drive), auto_render: true,
        variations, notes,
      })
      if (!res.ok) throw new Error(`Create failed (${res.status}). Nothing was rendered.`)
      void recordRenderBatch({ batch_id: batchId, source: "drive", template: "action_photo", file_ids: drive.map((f) => f.id) })
      setBatch(batchId)
      setStatus("Rendering your reel — different style every time. Preview appears below, and it arrives in Telegram for review.")
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Create failed. Nothing was rendered.")
    } finally { setBusy(false) }
  }

  const previewUrl = batch ? `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/${batch}/action_photo.mp4` : ""

  return (
    <div style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 16, padding: 20, margin: "24px 0" }}>
      <h2 style={{ marginTop: 0 }}>Photos 2 Reels</h2>
      <p style={{ opacity: .8 }}>Drop in action photos. Get a vertical reel — music, beats, effects, a different style every render. No words popping up.</p>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} style={{ background: "#14532d", color: "#fff", border: "none", borderRadius: 14, padding: "18px 28px", fontSize: 18, fontWeight: 800, cursor: "pointer" }}>Upload photos</button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { setUploads(Array.from(e.target.files ?? []).filter((f) => f.type.startsWith("image/"))); e.currentTarget.value = "" }} />
        <button type="button" onClick={chooseDrive} disabled={busy} className="btn">Choose from Google Drive</button>
        <select aria-label="Variations" value={variations} disabled={busy} onChange={(e) => setVariations(Number(e.target.value))} className="btn">
          <option value={1}>1 cut</option><option value={3}>3 cuts</option><option value={5}>5 cuts</option>
        </select>
        <button type="button" onClick={create} disabled={busy || total < 3} style={{ background: total >= 3 ? "#111" : "transparent", color: total >= 3 ? "#fff" : "inherit", border: "2px solid currentColor", borderRadius: 14, padding: "18px 28px", fontSize: 18, fontWeight: 700, cursor: total >= 3 ? "pointer" : "not-allowed", opacity: total >= 3 ? 1 : .45 }}>
          {busy ? "Creating..." : "Create reel"}
        </button>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginTop: 16 }}>
        <span style={{ fontWeight: 800 }}>Style</span>
        {[["adobe_moodboard", "Adobe Moodboard"], ["auto", "Auto"]].map(([value, label]) => (
          <button key={value} type="button" disabled={busy} onClick={() => setTemplate(value)} aria-pressed={template === value}
            style={{ background: template === value ? "#2563eb" : "#1d4ed8", color: "#fff", border: template === value ? "3px solid #93c5fd" : "3px solid transparent", borderRadius: 12, padding: "12px 22px", fontSize: 16, fontWeight: 800, cursor: "pointer", opacity: template === value ? 1 : .75 }}>{label}</button>
        ))}
      </div>
      <textarea aria-label="Photo URLs" placeholder="…or paste photo URLs, one per line (up to 100)" value={urls} onChange={(e) => setUrls(e.target.value)} rows={3} style={{ width: "100%", marginTop: 14, borderRadius: 12, padding: 12 }} />
      {total > 0 && <p>{total} photo(s) ready{drive.length ? ` · ${drive.length} Drive` : ""}{uploads.length ? ` · ${uploads.length} upload` : ""}{urlList.length ? ` · ${urlList.length} URL` : ""}</p>}
      {status && <p role="status">{status}</p>}
      {batch && (ready
        ? <div style={{ maxWidth: 360 }}><video controls preload="metadata" src={previewUrl} style={{ width: "100%", borderRadius: 12 }} /><div><a href={previewUrl} target="_blank" rel="noreferrer">Open / download</a></div></div>
        : <p>Rendering…</p>)}
    </div>
  )
}
