// Profile Preview. POST starts one look-up (Make -> Apify) and saves it; the page
// reads the row. GET serves its pictures and clips, since the platforms block
// other sites from showing them directly.
import { createClient } from "jsr:@supabase/supabase-js@2"
import { allowed, cleanHandle, normalize, type Platform, request } from "./normalize.ts"

const PER_DAY = 25, FRESH_HOURS = 24
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, range, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Expose-Headers": "content-length, content-range, accept-ranges" }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } })
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } })
const UUID = /^[0-9a-f-]{36}$/

async function look(id: string, platform: Platform, handle: string) {
  const finish = (row: Record<string, unknown>) => db.from("profile_previews").update(row).eq("id", id)
  try {
    const { data } = await db.from("server_settings").select("key,value").in("key", ["profile_preview_hook", "profile_preview_key"])
    const set = Object.fromEntries((data || []).map((r) => [r.key, r.value]))
    const { actor, input } = request(platform, handle)
    const r = await fetch(set.profile_preview_hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: set.profile_preview_key, actor, input: JSON.stringify(input) }), signal: AbortSignal.timeout(135000) })
    if (!r.ok) throw new Error(`look-up answered ${r.status}`)
    const rows = await r.json()
    const out = normalize(platform, handle, rows)
    if ("error" in out) await finish({ status: "failed", error: out.error })
    else await finish({ status: "done", profile: out.profile, media: out.media })
  } catch (e) {
    console.error("profile-preview", platform, e instanceof Error ? e.message : e)
    await finish({ status: "failed", error: "The platform didn't answer this time. Try again in a minute." })
  }
}

async function start(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")
  const { data: who } = await db.auth.getUser(token)
  if (!who?.user) return json(401, { error: "Sign in required" })
  const p = await req.json().catch(() => ({}))
  if (!["instagram", "tiktok", "facebook", "youtube"].includes(p.platform)) return json(400, { error: "Choose a platform." })
  const platform = p.platform as Platform, handle = cleanHandle(platform, String(p.handle || ""))
  if (!handle) return json(400, { error: "That doesn't look like a username." })
  if (!UUID.test(p.organization || "")) return json(400, { error: "Choose a workspace." })
  const { data: member } = await db.from("organization_members").select("user_id").eq("organization_id", p.organization).eq("user_id", who.user.id).maybeSingle()
  if (!member) return json(403, { error: "You are not in that workspace." })
  const mine = () => db.from("profile_previews").select("id", { count: "exact" }).eq("organization_id", p.organization)
  // Asking again the same day costs nothing. A look-up that died stops counting after 3 minutes.
  const since = (h: number) => new Date(Date.now() - h * 36e5).toISOString()
  if (!p.again) {
    const { data: kept } = await mine().eq("platform", platform).ilike("handle", handle.replace(/[_%\\]/g, "\\$&")).or(`and(status.eq.done,created_at.gt.${since(FRESH_HOURS)}),and(status.eq.running,created_at.gt.${since(.05)})`).order("created_at", { ascending: false }).limit(1)
    if (kept?.length) return json(200, { id: kept[0].id })
  }
  const { count } = await mine().gt("created_at", since(24)).limit(1)
  if ((count || 0) >= PER_DAY) return json(429, { error: `That's ${PER_DAY} new profiles today. Try again tomorrow.` })
  const { data: row, error } = await db.from("profile_previews").insert({ organization_id: p.organization, created_by: who.user.id, platform, handle }).select("id").single()
  if (error) return json(500, { error: "Could not start. Try again." })
  // @ts-ignore EdgeRuntime is provided by Supabase
  EdgeRuntime.waitUntil(look(row.id, platform, handle))
  return json(202, { id: row.id })
}

async function media(req: Request, url: URL) {
  const id = url.searchParams.get("id") || "", at = url.searchParams.get("m") || ""
  if (!UUID.test(id) || !/^(avatar|[ic]\d{1,2})$/.test(at)) return json(400, { error: "Unknown picture" })
  const { data } = await db.from("profile_previews").select("media").eq("id", id).maybeSingle()
  const item = data?.media?.items?.[Number(at.slice(1))]
  const link = at === "avatar" ? data?.media?.avatar : at[0] === "i" ? item?.image : item?.clip
  if (!link || !allowed(link)) return json(404, { error: "Not found" })
  const range = req.headers.get("range")
  const r = await fetch(link, { headers: { "User-Agent": "Mozilla/5.0", ...(range ? { Range: range } : {}) } })
  const type = r.headers.get("content-type") || ""
  if (!r.ok || !/^(image\/(jpeg|png|webp|avif|heic|gif)|video\/|application\/octet-stream|binary\/octet-stream)/.test(type)) return json(410, { error: "That picture has expired" })
  const h = new Headers({ ...CORS, "Content-Type": at[0] === "c" ? "video/mp4" : type, "Cache-Control": "public, max-age=86400", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff" })
  for (const k of ["content-length", "content-range"]) { const v = r.headers.get(k); if (v) h.set(k, v) }
  return new Response(r.body, { status: r.status, headers: h })
}

Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS })
  if (req.method === "GET") return media(req, new URL(req.url))
  if (req.method === "POST") return start(req)
  return json(405, { error: "Not allowed" })
})
