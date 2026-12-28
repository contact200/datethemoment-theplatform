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
  status?: "pending" | "approved" | "rejected"
  tags?: string[]
  thumbnail?: string
  animated?: string // hover-play animated preview (gif/webp/mp4)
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

const PENDING_SEEDS: ReferenceItem[] = [
  { id: "seed-pending-1", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/4a50ff230989091.Y3JvcCwxMTk0LDkzNCwxMDMsMA.png", title: "Betano X Bayern Munich", verdict: "like", status: "pending", tags: ["hero-cutout", "club-color-field", "broadcast"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-2", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/7c53f6117057429.Y3JvcCw5OTUsNzc4LDQ2MywxNTA.jpg", title: "ESPN Monday Night Football", verdict: "like", status: "pending", tags: ["dark-base", "saturated-accent", "light-streaks", "broadcast"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-3", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/9a3d59123094301.Y3JvcCwxMDc5LDg0NCwyMjcsMA.jpg", title: "Magma Obsidian", verdict: "like", status: "pending", tags: ["dark-base", "glow", "particles"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-4", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/cfa7df252610443.Y3JvcCwxMzgwLDEwODAsMjQyLDA.png", title: "Teaser Ederson Sele\u00e7\u00e3o Brasileira", verdict: "like", status: "pending", tags: ["hero-cutout", "club-color-field", "cinematic-buildup"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-5", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/6705c761861107.Y3JvcCwxMzgwLDEwODAsMjcwLDA.jpg", title: "Premier League TV Experience", verdict: "like", status: "pending", tags: ["broadcast", "layered-depth", "hud-brackets"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-6", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/afc0ad191975273.Y3JvcCwxMzE3LDEwMzAsMjY3LDE2.png", title: "INTER / Chinese New Year", verdict: "like", status: "pending", tags: ["club-color-field", "hero-cutout", "particles"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-7", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/f3d1e3180353801.Y3JvcCwxNzAyLDEzMzIsMzI4LDA.png", title: "Match Day", verdict: "like", status: "pending", tags: ["editorial-layout", "hero-cutout", "outlined-numbers"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-8", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/c1cd25233457661.Y3JvcCwyNzMwLDIxMzYsMTU1LDA.png", title: "Football advertising", verdict: "like", status: "pending", tags: ["full-bleed", "action-trails", "saturated-accent"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-9", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/e668fc112257345.Y3JvcCwxMzgwLDEwODAsNzEsMA.png", title: "Movistar+ football reel", verdict: "like", status: "pending", tags: ["broadcast", "rhythmic-cuts", "layered-depth"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-10", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/b039f5211690711.Y3JvcCwxMzgwLDEwODAsMjI1LDA.png", title: "Football Animation Video", verdict: "like", status: "pending", tags: ["object-transition", "speed-lines", "hero-cutout"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-11", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/9ae21f237687599.Y3JvcCwyMTYwLDE2ODksMCwzMjY.jpg", title: "Football animation", verdict: "like", status: "pending", tags: ["parallax", "hero-cutout", "club-color-field"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-12", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/9666ee155719735.Y3JvcCwxMzgwLDEwODAsMjcwLDA.jpg", title: "Portugal Football Observatory", verdict: "like", status: "pending", tags: ["editorial-layout", "clean", "hud-brackets"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-13", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/ef35c5171659531.Y3JvcCwxMDgsNjMyLDAsMA.jpg", title: "FIFA World Cup Qatar motion graphic", verdict: "like", status: "pending", tags: ["broadcast", "crest-payoff", "particles"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-14", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/5fbb9c126463077.Y3JvcCwxMzgwLDEwODAsMjkwLDA.png", title: "Liverpool vs Juventus", verdict: "like", status: "pending", tags: ["split-panels", "hero-cutout", "dark-base"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-15", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/f11cbf211537947.Y3JvcCwxMDgwLDg0NCwwLDExNw.png", title: "Brasileir\u00e3o Betano score animation", verdict: "like", status: "pending", tags: ["broadcast", "bars-stripes", "saturated-accent"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-16", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/27bdf1148435811.Y3JvcCwxMTgzLDkyNiw1MzksMTE0MA.png", title: "Football Trainer ad", verdict: "like", status: "pending", tags: ["hero-cutout", "full-bleed", "action-trails"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-17", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/d4d417208218827.Y3JvcCw4OTQsNzAwLDI1Miww.jpg", title: "Morocco Football outro", verdict: "like", status: "pending", tags: ["crest-payoff", "club-color-field", "glow"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-18", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/42f17d215303143.Y3JvcCwxMDg2LDg1MCwyLDA.png", title: "International Football Tournament edit", verdict: "like", status: "pending", tags: ["rhythmic-cuts", "freeze-explosion", "particles"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-19", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/a82280125873837.Y3JvcCw4MDgsNjMyLDAsMA.jpg", title: "Florence Logo Animation", verdict: "like", status: "pending", tags: ["crest-payoff", "clean", "cinematic-buildup"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-20", kind: "link", url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/235c06156876197.Y3JvcCwxMDgwLDg0NCwwLDc1MQ.jpg", title: "Yugoslavia football graphic", verdict: "like", status: "pending", tags: ["grain", "editorial-layout", "dark-base"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-21", kind: "link", url: "https://www.behance.net/search/projects/stadium%20graphics", storage_path: "", thumbnail: "", title: "GALACTIK STADIUM (stadium graphics)", verdict: "like", status: "pending", tags: ["stadium", "dark-base", "glow"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-22", kind: "link", url: "https://www.behance.net/search/projects/stadium%20graphics", storage_path: "", thumbnail: "", title: "Rangers FC (stadium graphics)", verdict: "like", status: "pending", tags: ["club-color-field", "crest-payoff", "broadcast"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-23", kind: "link", url: "https://remotion.dev/showcase", storage_path: "", thumbnail: "https://image.mux.com/o5LORQ00mPIa3ojlseQP2ElqM02rX8JphTxm7qG3o26hI/thumbnail.jpg?width=640", animated: "https://image.mux.com/o5LORQ00mPIa3ojlseQP2ElqM02rX8JphTxm7qG3o26hI/animated.gif?width=640", title: "SportGraphics matchday (Remotion)", verdict: "like", status: "pending", tags: ["editorial-layout", "club-color-field", "broadcast"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-24", kind: "link", url: "https://remotion.dev/showcase", storage_path: "", thumbnail: "https://image.mux.com/CjBZygWogZoMptDHSOgYFZ9019oQMIkQqliQlgpWpyP4/thumbnail.jpg?width=640", animated: "https://image.mux.com/CjBZygWogZoMptDHSOgYFZ9019oQMIkQqliQlgpWpyP4/animated.gif?width=640", title: "Submagic viral shorts (Remotion)", verdict: "like", status: "pending", tags: ["rhythmic-cuts", "punch-in", "sfx"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-25", kind: "link", url: "https://remotion.dev/showcase", storage_path: "", thumbnail: "https://image.mux.com/eLyQruncRGvNahd3n9hB44OuziMYqGgS8R1xyhbz02s4/thumbnail.jpg?width=640", animated: "https://image.mux.com/eLyQruncRGvNahd3n9hB44OuziMYqGgS8R1xyhbz02s4/animated.gif?width=640", title: "Fluidmotion animated backgrounds (Remotion)", verdict: "like", status: "pending", tags: ["gradient-field", "particles", "cinematic-buildup"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-26", kind: "link", url: "https://remotion.dev/showcase", storage_path: "", thumbnail: "https://image.mux.com/nDU01DSCFdvie6l9Z8u557TwSvJMsnhO3pfTqqXDuPbQ/thumbnail.jpg?width=640", animated: "https://image.mux.com/nDU01DSCFdvie6l9Z8u557TwSvJMsnhO3pfTqqXDuPbQ/animated.gif?width=640", title: "Banger Show music visuals (Remotion)", verdict: "like", status: "pending", tags: ["music-driven", "strobe-editorial", "dark-base"], note: "", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
]

function hostOf(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, "") } catch { return "link" }
}

// Hover-play preview (Mati 2026-12-28): Remotion animations must PLAY on
// hover. Animated preview (Mux animated.gif) swaps in over the poster;
// uploaded videos play muted/looped; poster fallback always underneath.
function RefPreview({ item, signedUrl }: { item: ReferenceItem; signedUrl?: string }) {
  const [hover, setHover] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const box: React.CSSProperties = { position: "relative", height: 180, overflow: "hidden", background: "#000" }
  const fill: React.CSSProperties = { width: "100%", height: "100%", objectFit: "cover", display: "block", pointerEvents: "none" }
  const enter = () => { setHover(true); videoRef.current?.play().catch(() => {}) }
  const leave = () => { setHover(false); videoRef.current?.pause() }
  let inner: React.ReactNode = null
  if (item.kind === "video" && signedUrl) {
    inner = <video ref={videoRef} src={signedUrl} muted loop playsInline preload="metadata" style={fill} />
  } else if (item.animated || item.thumbnail) {
    inner = <>
      {item.thumbnail && <img src={item.thumbnail} alt={item.title} loading="lazy" style={fill} />}
      {hover && item.animated && <img src={item.animated} alt="" style={{ ...fill, position: "absolute", inset: 0 }} />}
    </>
  } else if (item.kind === "image" && signedUrl) {
    inner = <img src={signedUrl} alt={item.title} style={fill} />
  }
  if (!inner) return null
  const badge = (item.animated || item.kind === "video") && !hover
    ? <span style={{ position: "absolute", right: 8, bottom: 8, background: BLUE, color: "#fff", borderRadius: 999, padding: "4px 12px", fontSize: 12, fontWeight: 800, pointerEvents: "none" }}>Hover to play</span>
    : null
  const content = <div style={box} onMouseEnter={enter} onMouseLeave={leave} onTouchStart={enter}>{inner}{badge}</div>
  return item.url
    ? <a href={item.url} target="_blank" rel="noreferrer" style={{ display: "block", textDecoration: "none" }}>{content}</a>
    : content
}

export default function References({ organizationId }: { organizationId: string }) {
  const [items, setItems] = useState<ReferenceItem[]>([])
  const [signed, setSigned] = useState<Record<string, string>>({})
  const [url, setUrl] = useState("")
  const [note, setNote] = useState("")
  const [verdict, setVerdict] = useState<"like" | "hate">("like")
  const [filter, setFilter] = useState<"pending" | "approved" | "rejected" | "all">("pending")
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
    const seedById = new Map([SEED, ...PENDING_SEEDS].map((i) => [i.id, i]))
    list = list.map((i) => { const seed = seedById.get(i.id); return seed && (!i.thumbnail || !i.animated) ? { ...i, thumbnail: i.thumbnail || seed.thumbnail, animated: i.animated || seed.animated } : i })
    const have = new Set(list.map((i) => i.id))
    const fresh = [SEED, ...PENDING_SEEDS].filter((i) => !have.has(i.id))
    if (fresh.length) {
      list = [...list, ...fresh]
      try { await save(list, uid) } catch { /* seeds show even if first write fails */ }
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

  async function decide(item: ReferenceItem, status: "approved" | "rejected") {
    const next = items.map((i) => i.id === item.id ? { ...i, status, verdict: (status === "approved" ? "like" : "hate") as "like" | "hate" } : i)
    setItems(next)
    try { await save(next, userId); setStatus(status === "approved" ? "Approved — this now steers renders." : "Rejected — excluded from renders.") }
    catch (e) { setStatus(e instanceof Error ? e.message : "Save failed.") }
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

  const shown = items.filter((i) => filter === "all" ? true : (i.status ?? "approved") === filter)
  const likes = items.filter((i) => (i.status ?? "approved") === "approved").length
  const pending = items.filter((i) => i.status === "pending").length
  const btn = (active: boolean): React.CSSProperties => ({
    background: active ? BLUE : "#fff", color: active ? "#fff" : BLUE,
    border: `2px solid ${BLUE}`, borderRadius: 12, padding: "12px 20px",
    fontSize: 16, fontWeight: 800, cursor: "pointer",
  })

  return (
    <div style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 16, padding: 20, margin: "24px 0" }}>
      <h2 style={{ marginTop: 0 }}>References</h2>
      <p style={{ opacity: .85 }}>Show the platform what you like — and what you hate. Every reference teaches the engine your taste, so renders get approved against this library, not by you watching every cut. {pending} waiting for your tap · {likes} approved steering renders</p>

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
        {(["pending", "approved", "rejected", "all"] as const).map((f) => (
          <button key={f} type="button" style={btn(filter === f)} onClick={() => setFilter(f)}>
            {f === "all" ? `All (${items.length})` : f === "pending" ? `Approve these (${pending})` : f === "approved" ? `Approved (${likes})` : `Rejected (${items.filter((i) => i.status === "rejected").length})`}
          </button>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 16 }}>
        {shown.map((item) => (
          <div key={item.id} style={{ border: `2px solid ${item.verdict === "like" ? BLUE : "#dc2626"}`, borderRadius: 14, overflow: "hidden" }}>
            <RefPreview item={item} signedUrl={signed[item.id]} />
            {item.kind === "link" && !item.thumbnail && !item.animated && (
              <a href={item.url} target="_blank" rel="noreferrer" style={{ display: "flex", height: 180, alignItems: "center", justifyContent: "center", background: BLUE, color: "#fff", fontWeight: 800, fontSize: 20, textDecoration: "none", padding: 16, textAlign: "center" }}>
                {hostOf(item.url)} ↗
              </a>
            )}
            <div style={{ padding: 14 }}>
              <strong>{item.status === "pending" ? "Pending" : item.status === "rejected" ? "Rejected" : "Approved"}</strong>{item.tags?.length ? <div style={{ opacity: .8, fontSize: 13 }}>{item.tags.join(" · ")}</div> : null}
              <div style={{ wordBreak: "break-word", margin: "6px 0" }}>{item.title}</div>
              {item.note && <p style={{ opacity: .85, margin: "6px 0" }}>{item.note}</p>}
              <small style={{ opacity: .7 }}>{item.source} · {new Date(item.created_at).toLocaleDateString()}</small>
              <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                {item.status === "pending" && <>
                  <button type="button" onClick={() => void decide(item, "approved")} style={{ background: BLUE, color: "#fff", border: "none", borderRadius: 10, padding: "12px 20px", fontWeight: 800, fontSize: 16, cursor: "pointer" }}>Approve</button>
                  <button type="button" onClick={() => void decide(item, "rejected")} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 10, padding: "12px 20px", fontWeight: 800, fontSize: 16, cursor: "pointer" }}>Reject</button>
                </>}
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
