// render-again-dispatch.mjs — rejection auto-fix dispatch.
// On Reject, dispatch ONE surgical fix: same video/plan, only the flagged
// change (motion run_fix reuses cached segments). Guard: if this rejection
// already has a fix_batch_id, return it instead of dispatching again —
// rejecting the fixed version is a new rejection and may chain once more.
import { randomUUID } from "node:crypto";
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const GITHUB_TOKEN = process.env.GH_WORKFLOW_DISPATCH_TOKEN;
const hits = new Map();
const BATCH_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
function json(statusCode, obj) { return { statusCode, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, body: JSON.stringify(obj) }; }
async function sb(token, path, opts = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, { ...opts, headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "content-type": "application/json", ...(opts.headers || {}) }, signal: AbortSignal.timeout(8000) });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}
async function verifyUser(token) { const r = await sb(token, "/auth/v1/user"); return r.ok ? (r.body?.id || r.body?.user?.id || null) : null; }
const enc = (items) => Buffer.from(JSON.stringify(items), "utf8").toString("base64url");
function itemsFromIds(ids) { return ids.map((id) => ({ id, name: id, mime_type: "video/mp4", kind: "video", size_bytes: 0 })); }
export async function handler(event) {
  if (event.httpMethod !== "POST") return json(405, { error: "method_not_allowed" });
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !GITHUB_TOKEN) return json(500, { error: "render_again_not_configured" });
  const token = (event.headers?.authorization || "").replace(/^Bearer /, "");
  if (!token) return json(401, { error: "missing_token" });
  const userId = await verifyUser(token);
  if (!userId) return json(401, { error: "invalid_token" });
  const now = Date.now();
  const recent = (hits.get(userId) || []).filter((t) => now - t < 60000);
  if (recent.length >= 10) return json(429, { error: "rate_limited" });
  recent.push(now); hits.set(userId, recent);
  let body; try { body = JSON.parse(event.body || ""); } catch { return json(400, { error: "bad_json" }); }
  const sourceBatchId = body?.source_batch_id;
  const feedback = typeof body?.feedback === "string" ? body.feedback.trim().slice(0, 2000) : "";
  const template = typeof body?.template === "string" ? body.template.slice(0, 80) : "";
  const chips = Array.isArray(body?.chips) ? body.chips.filter((c) => typeof c === "string").slice(0, 6) : [];
  const clipPosition = typeof body?.clip_position === "string" ? body.clip_position.slice(0, 20) : "";
  if (!BATCH_ID_RE.test(sourceBatchId || "")) return json(400, { error: "bad_source_batch_id" });
  if (!feedback && chips.length === 0) return json(400, { error: "bad_feedback" });
  // One auto-fix per rejection.
  const existing = await sb(token, `/rest/v1/reel_feedback?batch_id=eq.${encodeURIComponent(sourceBatchId)}&template=eq.${encodeURIComponent(template)}&select=fix_batch_id,fix_status,fix_summary`);
  const prior = Array.isArray(existing.body) ? existing.body[0] : null;
  if (prior?.fix_batch_id && prior.fix_status !== "failed") return json(200, { ok: true, batch_id: prior.fix_batch_id, parent_batch_id: sourceBatchId, already_fixing: true, fix_summary: prior.fix_summary || null });
  // Source: platform render batch OR automation run.
  let items = null, sourceTemplate = template, sourceKind = "drive", automationId = null, telegramChatId = "";
  const batch = await sb(token, `/rest/v1/dtm_render_batches?batch_id=eq.${encodeURIComponent(sourceBatchId)}&select=source,template,file_ids`);
  const brow = Array.isArray(batch.body) ? batch.body[0] : null;
  if (brow?.file_ids?.length) { items = itemsFromIds(brow.file_ids); sourceTemplate = brow.template || template; sourceKind = brow.source || "drive"; }
  if (!items) {
    const run = await sb(token, `/rest/v1/reel_automation_runs?batch_id=eq.${encodeURIComponent(sourceBatchId)}&select=automation_id,template`);
    const rrow = Array.isArray(run.body) ? run.body[0] : null;
    if (rrow?.automation_id) {
      automationId = rrow.automation_id; sourceTemplate = rrow.template || template;
      const auto = await sb(token, `/rest/v1/reel_automations?id=eq.${encodeURIComponent(automationId)}&select=footage,template,telegram_chat_id`);
      const arow = Array.isArray(auto.body) ? auto.body[0] : null;
      if (Array.isArray(arow?.footage) && arow.footage.length) { items = arow.footage; sourceTemplate = arow.template || sourceTemplate; telegramChatId = arow.telegram_chat_id || ""; }
    }
  }
  if (!items?.length) return json(404, { error: "source_batch_not_found" });
  const newBatchId = `fix-${randomUUID()}`;
  await sb(token, "/rest/v1/dtm_render_batches", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ batch_id: newBatchId, user_id: userId, source: sourceKind, template: sourceTemplate, file_ids: items.map((i) => i.id), feedback, parent_batch_id: sourceBatchId, status: "rendering" }) });
  if (automationId) await sb(token, "/rest/v1/reel_automation_runs", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ automation_id: automationId, user_id: userId, batch_id: newBatchId, template: sourceTemplate, source: "fix", status: "running", detail: `Auto-fix of ${sourceBatchId}: ${feedback}`.slice(0, 500) }) });
  await sb(token, `/rest/v1/reel_feedback?batch_id=eq.${encodeURIComponent(sourceBatchId)}&template=eq.${encodeURIComponent(template)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ fix_batch_id: newBatchId, fix_status: "fixing", fix_requested_at: new Date().toISOString() }) });
  const inputs = { drive_items_b64: enc(items), batch_id: newBatchId, style_name: sourceTemplate, notes: feedback, user_id: userId, fix_of_batch_id: sourceBatchId, fix_slug: template, fix_instructions: feedback, fix_chips: chips.join(","), fix_clip_position: clipPosition, telegram_chat_id: telegramChatId };
  const gh = await fetch("https://api.github.com/repos/contact200/datethemoment-motion/actions/workflows/numbered-archive.yml/dispatches", { method: "POST", headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${GITHUB_TOKEN}`, "X-GitHub-Api-Version": "2022-11-28", "content-type": "application/json" }, body: JSON.stringify({ ref: "main", inputs }), signal: AbortSignal.timeout(10000) });
  if (gh.status !== 204) { await sb(token, `/rest/v1/reel_feedback?batch_id=eq.${encodeURIComponent(sourceBatchId)}&template=eq.${encodeURIComponent(template)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ fix_status: "failed" }) }); return json(502, { error: "render_dispatch_failed", github_status: gh.status }); }
  return json(202, { ok: true, batch_id: newBatchId, parent_batch_id: sourceBatchId });
}
