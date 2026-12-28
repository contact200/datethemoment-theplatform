import { useCallback, useEffect, useRef, useState } from "react"
import { supabase } from "./lib/supabase"

// References (Mati 2026-12-28): taste intake INSIDE the platform, so the
// platform/engine learns what he likes instead of references living in chat.
// Paste any link (Behance/Instagram/YouTube/…) or upload image/video, tag
// Like / Hate, optional note. Grid with previews, delete.
//
// Storage (existing pattern, no new table/migration needed): the private
// dtm-uploads bucket (authenticated insert/select/delete policies already
// live). Library JSON at references/<user_id>/library.json, uploads at
// references/<user_id>/files/<uuid>.<ext>. The motion engine and the daily
// reference-scrape agent read/write the same JSON server-side with the
// service-role key — see docs/references.md for the exact API + schema.
const BUCKET = "dtm-uploads"
const BLUE = "#2563eb"

export type ReferenceItem = {
  id: string
  kind: "link" | "image" | "video"
  url: string // external URL for links; "" for uploads
  storage_path: string // bucket path for uploads; "" for links
  title: string
  verdict: "like" | "hate"
  note: string
  source: "platform" | "daily-scrape" | "seed"
  organization_id: string
  created_at: string
}

const SEED: ReferenceItem = {
  id: "seed-behance-football-motion",
  kind: "link",
  url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects",
  storage_path: "",
  title: "Behance — football motion graphics (After Effects)",
  verdict: "like",
  note: "Hero cutouts over club-color fields, layered depth, outlined numbers as graphic shapes, bars/HUD brackets, grain, light streaks, dark base + saturated accent. No words in our reels.",
  source: "seed",
  organization_id: "",
  created_at: "2026-12-28T20:43:00.000Z",
}

function hostOf(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, "") } catch { return "link" }
}

export default function References({ organizationId }: { organizationId: string }) {
  const [items, setItems] = useState<ReferenceItem[]>([])
  const [signed, setSigned] = useState<Record<string, string>>({})
  const [url, setUrl] = useState("")
  const [note, setNote] = useState("")
  const [verdict, setVerdict] = useState<"like" | "hate">("like")
  const [filter, setFilter] = useState<"all" | "like" | "hate">("all")
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("")
  const [userId, setUserId] = useState("")
  const fileRef = useRef<HTMLInputElement>(null)

  const libraryPath = userId ? `references/${userId}/library.json` : ""

  const save = useCallback(async (next: ReferenceItem[], uid: string) => {
    const path = `references/${uid}/library.json`
    // Bucket has insert/select/delete policies (no update): delete + insert.
    await supabase!.storage.from(BUCKET).remove([path])
    const blob = new Blob([JSON.stringify({ version: 1, references: next }, null, 2)], { type: "application/json" })
    const { error } = await supabase!.storage.from(BUCKET).upload(path, blob, { contentType: "application/json", upsert: false })
    if (error) throw error
  }, [])

  const load = useCallback(async () => {
    const { data: session } = await supabase!.auth.getSession()
    const uid = session?.session?.user?.id ?? ""
    setUserId(uid)
    if (!uid) { setStatus("Sign in to see references."); return }
    const { data, error } = await supabase!.storage.from(BUCKET).download(`references/${uid}/library.json`)
    let list: ReferenceItem[] = []
    if (!error && data) {
      try { list = (JSON.parse(await data.text()).references ?? []) as ReferenceItem[] } catch { list = [] }
    }
    if (!list.length) {
      list = [SEED]
      try { await save(list, uid) } catch { /* seed shows even if first write fails */ }
    }
    setItems(list)
    const uploads = list.filter((i) => i.storage_path)
    if (uploads.length) {
      const { data: urls } = await supabase!.storage.from(BUCKET).createSignedUrls(uploads.map((i) => i.storage_path), 3600)
      const map: Record<string, string> = {}
      ;(urls ?? []).forEach((u, idx) => { if (u.signedUrl) map[uploads[idx].id] = u.signedUrl })
      setSigned(map)
    }
  }, [save])

  useEffect(() => { void load() }, [load])

  async function addLink() {
    const clean = url.trim()
    if (!/^https?:\/\//.test(clean)) { setStatus("Paste a full link first (https://…)."); return }
    if (items.some((i) => i.url === clean)) { setStatus("That link is already in References."); return }
    setBusy(true)
    try {
      const item: ReferenceItem = {
        id: crypto.randomUUID(), kind: "link", url: clean, storage_path: "",
        title: hostOf(clean), verdict, note: note.trim(), source: "platform",
        organization_id: organizationId, created_at: new Date().toISOString(),
      }
      const next = [item, ...items]
      await save(next, userId); setItems(next); setUrl(""); setNote("")
      setStatus(verdict === "like" ? "Saved as Like — the engine learns from this." : "Saved as Hate — the engine avoids this.")
    } catch (e) { setStatus(e instanceof Error ? e.message : "Save failed.") } finally { setBusy(false) }
  }

  async function addFiles(files: File[]) {
    if (!files.length) return
    setBusy(true)
    try {
      const added: ReferenceItem[] = []
      for (const file of files.slice(0, 10)) {
        const isVideo = file.type.startsWith("video/")
        if (!isVideo && !file.type.startsWith("image/")) continue
        const ext = (file.name.split(".").pop() || (isVideo ? "mp4" : "jpg")).toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"
        const path = `references/${userId}/files/${crypto.randomUUID()}.${ext}`
        const { error } = await supabase!.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })
        if (error) throw error
        added.push({
          id: crypto.randomUUID(), kind: isVideo ? "video" : "image", url: "", storage_path: path,
          title: file.name, verdict, note: note.trim(), source: "platform",
          organization_id: organizationId, created_at: new Date().toISOString(),
        })
      }
      if (!added.length) { setStatus("Choose image or video files."); return }
      const next = [...added, ...items]
      await save(next, userId); setItems(next); setNote("")
      setStatus(`Saved ${added.length} reference(s) as ${verdict === "like" ? "Like" : "Hate"}.`)
      void load()
    } catch (e) { setStatus(e instanceof Error ? e.message : "Upload failed.") } finally { setBusy(false) }
  }

  async function remove(item: ReferenceItem) {
    setBusy(true)
    try {
      const next = items.filter((i) => i.id !== item.id)
      await save(next, userId); setItems(next)
      if (item.storage_path) await supabase!.storage.from(BUCKET).remove([item.storage_path])
      setStatus("Reference deleted.")
    } catch (e) { setStatus(e instanceof Error ? e.message : "Delete failed.") } finally { setBusy(false) }
  }

  const shown = items.filter((i) => filter === "all" || i.verdict === filter)
  const likes = items.filter((i) => i.verdict === "like").length
  const btn = (active: boolean): React.CSSProperties => ({
    background: active ? BLUE : "#fff", color: active ? "#fff" : BLUE,
    border: `2px solid ${BLUE}`, borderRadius: 12, padding: "12px 20px",
    fontSize: 16, fontWeight: 800, cursor: "pointer",
  })

  return (
    <div style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 16, padding: 20, margin: "24px 0" }}>
      <h2 style={{ marginTop: 0 }}>References</h2>
      <p style={{ opacity: .85 }}>Show the platform what you like — and what you hate. Every reference teaches the engine your taste, so renders get approved against this library, not by you watching every cut. {likes} Like · {items.length - likes} Hate</p>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" style={btn(verdict === "like")} onClick={() => setVerdict("like")}>Like</button>
        <button type="button" style={{ ...btn(verdict === "hate"), background: verdict === "hate" ? "#dc2626" : "#fff", color: verdict === "hate" ? "#fff" : "#dc2626", borderColor: "#dc2626" }} onClick={() => setVerdict("hate")}>Hate</button>
        <input aria-label="Reference link" placeholder="Paste a link — Behance, Instagram, YouTube, anywhere" value={url}
          onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void addLink() }}
          style={{ flex: "1 1 320px", borderRadius: 12, padding: 14, fontSize: 16 }} />
        <button type="button" disabled={busy} onClick={() => void addLink()} style={{ background: BLUE, color: "#fff", border: "none", borderRadius: 12, padding: "14px 24px", fontSize: 16, fontWeight: 800, cursor: "pointer" }}>Add link</button>
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} style={{ background: BLUE, color: "#fff", border: "none", borderRadius: 12, padding: "14px 24px", fontSize: 16, fontWeight: 800, cursor: "pointer" }}>Upload image / video</button>
        <input ref={fileRef} type="file" accept="image/*,video/*" multiple hidden
          onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.currentTarget.value = "" }} />
      </div>
      <input aria-label="Note" placeholder="Optional note — what exactly do you like / hate about it?" value={note}
        onChange={(e) => setNote(e.target.value)} style={{ width: "100%", marginTop: 12, borderRadius: 12, padding: 14, fontSize: 16, boxSizing: "border-box" }} />
      {status && <p role="status">{status}</p>}

      <div style={{ display: "flex", gap: 10, margin: "18px 0 12px", flexWrap: "wrap" }}>
        {(["all", "like", "hate"] as const).map((f) => (
          <button key={f} type="button" style={btn(filter === f)} onClick={() => setFilter(f)}>
            {f === "all" ? `All (${items.length})` : f === "like" ? `Like (${likes})` : `Hate (${items.length - likes})`}
          </button>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 16 }}>
        {shown.map((item) => (
          <div key={item.id} style={{ border: `2px solid ${item.verdict === "like" ? BLUE : "#dc2626"}`, borderRadius: 14, overflow: "hidden" }}>
            {item.kind === "image" && signed[item.id] && <img src={signed[item.id]} alt={item.title} style={{ width: "100%", height: 180, objectFit: "cover", display: "block" }} />}
            {item.kind === "video" && signed[item.id] && <video src={signed[item.id]} controls preload="metadata" style={{ width: "100%", height: 180, objectFit: "cover", display: "block", background: "#000" }} />}
            {item.kind === "link" && (
              <a href={item.url} target="_blank" rel="noreferrer" style={{ display: "flex", height: 180, alignItems: "center", justifyContent: "center", background: BLUE, color: "#fff", fontWeight: 800, fontSize: 20, textDecoration: "none", padding: 16, textAlign: "center" }}>
                {hostOf(item.url)} ↗
              </a>
            )}
            <div style={{ padding: 14 }}>
              <strong>{item.verdict === "like" ? "Like" : "Hate"}</strong>
              <div style={{ wordBreak: "break-word", margin: "6px 0" }}>{item.title}</div>
              {item.note && <p style={{ opacity: .85, margin: "6px 0" }}>{item.note}</p>}
              <small style={{ opacity: .7 }}>{item.source} · {new Date(item.created_at).toLocaleDateString()}</small>
              <div style={{ marginTop: 10 }}>
                <button type="button" disabled={busy} onClick={() => void remove(item)}
                  style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 10, padding: "10px 18px", fontWeight: 800, cursor: "pointer" }}>Delete</button>
              </div>
            </div>
          </div>
        ))}
      </div>
      {!shown.length && <p>No references here yet — paste the first link above.</p>}
      <p style={{ opacity: .7, fontSize: 13 }}>Stored per workspace in the platform ({BUCKET}/{libraryPath || "references/<user>/library.json"}). The engine and daily scrape read/write the same library — see docs/references.md.</p>
    </div>
  )
}
