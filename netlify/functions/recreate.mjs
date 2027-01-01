// Reverse Engineer: start a rebuild, follow it, and save, rename or reword the
// result. All writes go through two workflows in the motion repo, so the
// existing workflow token is enough and the browser never talks to GitHub.
const REPO = "contact200/datethemoment-motion"
const API = `https://api.github.com/repos/${REPO}/actions`
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } })
const BATCH = /^recreate-[a-z0-9-]{8,60}$/
const STYLE_ID = /^[a-z0-9_-]{1,80}$/
const UPLOAD = /^upload:[A-Za-z0-9/_.-]{5,300}$/
const text = (v, max) => typeof v === "string" && v.length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v)
const PHOTO = /^photo-reels\/[a-z0-9-]{36}\.[a-z0-9]{1,5}$/
// An ad made straight from the new style: his idea and footage, or null when it is not valid.
export function adInputs(ad) {
  if (!ad || typeof ad !== "object" || !text(ad.about ?? "", 500) || /[\n\t]/.test(ad.about ?? "")) return null
  const footage = ad.footage || "", photos = ad.photos || []
  if (typeof footage !== "string" || footage.length > 55000 || !/^[A-Za-z0-9+/_=-]*$/.test(footage)) return null
  if (!Array.isArray(photos) || photos.length > 60 || !photos.every((x) => typeof x === "string" && PHOTO.test(x))) return null
  if ((!footage && !photos.length) || ![1, 3, 5].includes(ad.versions)) return null
  if (!["", "business", "personal", "travel"].includes(ad.voice ?? "")) return null
  return { about: ad.about || "", voice: ad.voice || "", footage, photos: JSON.stringify(photos), samples: String(ad.versions), send: String(ad.send === true) }
}
const isLink = (v) => { try { return v.length <= 1000 && new URL(v).protocol === "https:" } catch { return false } }

// Step names in reverse-engineer.yml -> what the page shows.
const STEPS = [
  ["Get the video", "Getting the video", "That link could not be downloaded. Upload the video instead."],
  ["Rebuild it", "Studying every frame and rebuilding it", "The video downloaded, but rebuilding it failed."],
  ["Save the draft", "Adding it to your templates", "The rebuild worked, but saving it failed."],
  ["Try it with your footage", "Trying it with your footage", ""],
]

// reverse-engineer.yml runs one "Reason: ..." step when a download fails.
const REASONS = {
  limited: "Instagram only shows this post to people who are signed in. It may have an age limit, be private, or be removed, so the platform can't open it. Save or screen-record it on your phone, then upload that here.",
  photos: "That post has photos but no video. Try a link to a video or reel.",
  busy: "The site is refusing downloads right now, after several tries. Try again in a few minutes, or upload the video.",
}

async function signedIn(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim()
  const base = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "")
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!token || !base || !key) return null
  try {
    const r = await fetch(`${base}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) })
    const u = r.ok ? await r.json() : null
    return u && u.id ? u.id : null
  } catch { return null }
}
const github = (path, init = {}) => fetch(API + path, { ...init, signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${process.env.GH_WORKFLOW_DISPATCH_TOKEN}`, Accept: "application/vnd.github+json", "Content-Type": "application/json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "datethemoment-platform" } })
const dispatch = (file, inputs) => github(`/workflows/${file}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main", inputs }) })

export function progressFrom(run, steps) {
  const at = (name) => steps.find((s) => s.name === name)
  const done = STEPS.filter(([n]) => at(n)?.conclusion === "success").length
  const current = STEPS.find(([n]) => at(n)?.status === "in_progress") || STEPS[Math.min(done, STEPS.length - 1)]
  const failed = STEPS.find(([n]) => at(n)?.conclusion === "failure")
  const reason = Object.keys(REASONS).find((r) => at(`Reason: ${r}`)?.conclusion === "success")
  const saved = at("Save the draft")?.conclusion === "success"
  const out = { step: done, steps: STEPS.length, label: run.status === "queued" ? "Waiting to start" : current[1], saved }
  if (run.status !== "completed") return { ...out, state: "running" }
  if (run.conclusion === "success") return { ...out, state: "done" }
  if (saved) return { ...out, state: "done", sample_failed: true }
  return { ...out, state: "failed", error: run.conclusion === "cancelled" ? "This was cancelled on GitHub." : REASONS[reason] || failed?.[2] || "Setup failed on GitHub before it reached your video. Try again.", upload: failed?.[0] === "Get the video", url: run.html_url }
}

export default async (req) => {
  if (!(await signedIn(req))) return json(401, { error: "Sign in required" })
  if (!process.env.GH_WORKFLOW_DISPATCH_TOKEN) return json(503, { error: "GitHub is not connected" })
  try {
    if (req.method === "GET") {
      const batch = new URL(req.url).searchParams.get("batch") || ""
      if (!BATCH.test(batch)) return json(400, { error: "Unknown request" })
      const r = await github("/workflows/reverse-engineer.yml/runs?per_page=50")
      if (!r.ok) return json(502, { error: "GitHub did not answer" })
      const run = ((await r.json()).workflow_runs || []).find((x) => x.display_title === `recreate ${batch}`)
      if (!run) return json(200, { state: "running", step: 0, steps: STEPS.length, label: "Waiting to start" })
      const j = await github(`/runs/${run.id}/jobs`)
      return json(200, progressFrom(run, j.ok ? (await j.json()).jobs?.[0]?.steps || [] : []))
    }
    if (req.method !== "POST") return json(405, { error: "Not allowed" })
    const p = await req.json().catch(() => null)
    if (p?.action === "create") {
      const ref = String(p.reference || "").trim()
      if (!(isLink(ref) || (UPLOAD.test(ref) && !ref.includes(".."))) || !text(p.name, 80) || !p.name.trim() || !text(p.notes || "", 1000) || !["look", "graphics", "all"].includes(p.follow || "look")) return json(400, { error: "Check the link and the name." })
      const ad = p.ad === undefined ? {} : adInputs(p.ad)
      if (!ad) return json(400, { error: "Check your idea and footage. Very long lists of clips do not fit, so try fewer." })
      const batch = `recreate-${crypto.randomUUID()}`
      const r = await dispatch("reverse-engineer.yml", { reference_url: ref, style_name: p.name.trim(), notes: p.notes || "", batch_id: batch, sample: "true", follow: p.follow || "look", ...ad })
      return r.ok ? json(202, { batch }) : json(502, { error: "GitHub did not start the rebuild." })
    }
    if (p?.action === "cancel") {
      if (!BATCH.test(p.batch || "")) return json(400, { error: "Unknown request" })
      const r = await github("/workflows/reverse-engineer.yml/runs?per_page=50")
      if (!r.ok) return json(502, { error: "GitHub did not answer. Try again." })
      const run = ((await r.json()).workflow_runs || []).find((x) => x.display_title === `recreate ${p.batch}`)
      // Failed and finished runs have nothing left to stop.
      if (!run) return json(409, { error: "It has not started yet. Try again in a few seconds." })
      if (run.status === "completed") return json(200, { ok: true })
      const c = await github(`/runs/${run.id}/cancel`, { method: "POST" })
      return c.ok || c.status === 409 ? json(202, { ok: true }) : json(502, { error: "GitHub could not cancel it. Try again." })
    }
    if (p?.action === "edit") {
      const change = {}
      if (p.name !== undefined) { if (!text(p.name, 80) || !p.name.trim()) return json(400, { error: "Give it a name." }); change.name = p.name.trim() }
      if (p.status !== undefined) { if (!["draft", "saved", "hidden"].includes(p.status)) return json(400, { error: "Unknown change" }); change.status = p.status }
      if (p.texts !== undefined) {
        const ok = p.texts && typeof p.texts === "object" && !Array.isArray(p.texts) && Object.entries(p.texts).every(([k, v]) => /^\d{1,3}$/.test(k) && Array.isArray(v) && v.length <= 8 && v.every((x) => text(x, 90)))
        if (!ok) return json(400, { error: "Those words are too long." })
        change.texts = p.texts
      }
      if (p.modes !== undefined) {
        if (!p.modes || typeof p.modes !== "object" || Array.isArray(p.modes) || !Object.entries(p.modes).every(([k, v]) => /^\d{1,3}$/.test(k) && (v === "new" || v === "keep"))) return json(400, { error: "Unknown change" })
        change.modes = p.modes
      }
      if (p.voice !== undefined) { if (!/^[a-z0-9_-]{1,60}$/.test(p.voice)) return json(400, { error: "Unknown change" }); change.voice = p.voice }
      if (p.sound !== undefined) { if (!["music", "effects", "clips"].includes(p.sound)) return json(400, { error: "Unknown change" }); change.sound = p.sound }
      if (!STYLE_ID.test(p.id || "") || !Object.keys(change).length) return json(400, { error: "Unknown change" })
      const r = await dispatch("style-edit.yml", { style_id: p.id, change: JSON.stringify(change), batch_id: "" })
      return r.ok ? json(202, { ok: true }) : json(502, { error: "GitHub did not take the change." })
    }
    return json(400, { error: "Unknown request" })
  } catch { return json(502, { error: "GitHub did not answer. Try again." }) }
}
