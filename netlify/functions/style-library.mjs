// Reverse-engineered styles live in the private motion repo
// (content_engine/library/styles/*.json, saved by the Reverse Engineer
// pipeline). The browser cannot read that repo, so this function proxies
// the GitHub contents API server-side, following engine-dispatch.mjs:
// same Supabase user check, same GitHub token env var.
const STYLES_DIR = "content_engine/library/styles"
const REPO = "contact200/datethemoment-motion"
// Only used if GitHub is unreachable, so existing styles stay pickable;
// the engine resolves the slug from its own library.
const FALLBACK = [
  { id: "fast_cut_travel_retro", name: "Fast Cut Travel Retro" },
  { id: "skool_ai_promo", name: "Skool AI Promo" },
]
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=60" } })
async function verifySupabaseUser(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim()
  const base = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/$/, "")
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ""
  if (!token || !base || !anon) return null
  const r = await fetch(base + "/auth/v1/user", { headers: { apikey: anon, Authorization: "Bearer " + token } })
  if (!r.ok) return null
  const user = await r.json().catch(() => null)
  return user && user.id ? user : null
}
// What the Reverse Engineer page needs to show and edit a recreated template.
function template(s) {
  const r = s.recreation
  if (!r) return {}
  return { recreated: true, status: s.status === "hidden" ? "hidden" : "saved", batch_id: s.batch_id || "", created_at: s.created_at || "", url: s.source?.url || "", seconds: Math.round(r.shots.reduce((n, x) => n + x.n, 0) / r.fps * 10) / 10, shots: r.shots.length, pictures: r.shots.reduce((n, x) => n + (x.layout?.length || 1), 0), wide: r.width > r.height, texts: (r.texts || []).map((t) => t.lines), modes: (r.texts || []).map((_, i) => r.copy?.roles?.[i]?.mode === "new" ? "new" : "keep"), parts: (r.texts || []).map((t) => t.scene === undefined ? "" : `Screen ${t.scene + 1}, ${{ label: "small text", title: "main words", line: "supporting line" }[t.part] || "text"}`), voice: r.copy?.voice || "business", idea: r.copy?.idea || "", sound: s.sound || "music", changes: !!r.copy && (s.follow || "look") === "look", cannot_match: s.about?.cannot_match || [] }
}
// One Idea Hub per voice: it takes turns through his saved references.
export function ideaHubs(styles) {
  return Object.entries({ business: "my business", personal: "me", travel: "my travel" }).flatMap(([voice, who]) => {
    const n = styles.filter((s) => s.recreated && s.status === "saved" && s.voice === voice && s.changes !== undefined && s.idea).length
    return n ? [{ id: `idea_hub_${voice}`, name: `Idea Hub: ${who}`, description: `Takes turns through your ${n} saved reference${n === 1 ? "" : "s"}. Every video gets its own look, words and music.`, source: "hub" }] : []
  })
}
const titleCase = (id) => id.split(/[_-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ")
export default async (req) => {
  if (req.method !== "GET") return json(405, { error: "GET only" })
  if (!(await verifySupabaseUser(req))) return json(401, { error: "Sign in required" })
  const ghToken = process.env.GH_STYLE_LIBRARY_TOKEN || process.env.GH_WORKFLOW_DISPATCH_TOKEN || process.env.GITHUB_TOKEN || ""
  try {
    if (!ghToken) throw new Error("no GitHub token configured")
    const headers = { Authorization: "Bearer " + ghToken, Accept: "application/vnd.github+json", "User-Agent": "datethemoment-platform" }
    const listRes = await fetch("https://api.github.com/repos/" + REPO + "/contents/" + STYLES_DIR + "?ref=main", { headers })
    if (!listRes.ok) throw new Error("GitHub list " + listRes.status)
    const entries = (await listRes.json()).filter((e) => e.type === "file" && e.name.endsWith(".json"))
    const styles = (await Promise.all(entries.map(async (e) => {
      const id = e.name.replace(/\.json$/, "")
      let name = titleCase(id), description = "", more = {}
      try {
        const r = await fetch(e.url, { headers: { ...headers, Accept: "application/vnd.github.raw+json" } })
        if (r.ok) { const s = await r.json(); if (s.kind && s.kind !== "style") return null; name = s.style_name || s.name || name; description = s.summary || s.description || ""; more = template(s) }
      } catch { /* keep filename-derived name */ }
      return { id, name, description, source: "reverse-engineered", ...more }
    }))).filter(Boolean)
    styles.sort((a, b) => a.name.localeCompare(b.name))
    // Every rebuilt video is offered everywhere unless he removed it.
    const everything = new URL(req.url).searchParams.has("all")
    return json(200, { styles: everything ? [...ideaHubs(styles), ...styles] : [...ideaHubs(styles), ...styles.filter((s) => s.status !== "hidden")], degraded: false })
  } catch (err) {
    return json(200, { styles: FALLBACK.map((s) => ({ ...s, description: "", source: "reverse-engineered" })), degraded: true, detail: String((err && err.message) || err) })
  }
}
