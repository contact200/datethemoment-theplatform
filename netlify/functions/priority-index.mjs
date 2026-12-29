// Auto-index-on-demand: dispatch whole-drive-index scoped to chosen Drive IDs.
// Reuses GH_WORKFLOW_DISPATCH_TOKEN (already dispatches to datethemoment-motion).
import { motionRepo } from "../lib/engine-config.mjs";
const WF = "whole-drive-index.yml";
const json = (status, body) => ({ statusCode: status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function verifyUser(event) {
  const auth = event.headers.authorization || event.headers.Authorization || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!token || !url || !key) return null;
  const r = await fetch(url + "/auth/v1/user", { headers: { apikey: key, Authorization: "Bearer " + token } });
  return r.ok ? await r.json() : null;
}
async function indexedIds(ids) {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key || !ids.length) return new Set();
  // Chunked: one bare query caps at 1000 section rows, which made indexed
  // files in a big pool look missing and re-indexed / dropped them.
  const out = new Set();
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    for (let offset = 0; ; offset += 1000) {
      const q = url + "/rest/v1/archive_sections?select=drive_file_id&drive_file_id=in.(" + chunk.join(",") + ")&limit=1000&offset=" + offset;
      const r = await fetch(q, { headers: { apikey: key, Authorization: "Bearer " + key } });
      if (!r.ok) return out;
      const rows = await r.json();
      for (const x of rows) out.add(x.drive_file_id);
      if (!Array.isArray(rows) || rows.length < 1000) break;
    }
  }
  return out;
}
function gh(path, opts) {
  return fetch("https://api.github.com" + path, { ...opts, headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + process.env.GH_WORKFLOW_DISPATCH_TOKEN, "X-GitHub-Api-Version": "2022-11-28", ...(opts && opts.headers) } });
}
async function findRun(requestId) {
  const r = await gh("/repos/" + motionRepo() + "/actions/workflows/" + WF + "/runs?event=workflow_dispatch&per_page=30");
  if (!r.ok) return null;
  const d = await r.json();
  const title = "Priority index " + requestId;
  return (d.workflow_runs || []).find((x) => x.display_title === title) || null;
}
export async function handler(event) {
  if (event.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (!process.env.GH_WORKFLOW_DISPATCH_TOKEN) return json(500, { error: "Indexing is not configured on the server." });
  const user = await verifyUser(event);
  if (!user) return json(401, { error: "Sign in required." });
  let body = {}; try { body = JSON.parse(event.body || "{}"); } catch { return json(400, { error: "Bad JSON" }); }
  const ids = [...new Set((body.file_ids || []).filter((x) => typeof x === "string" && /^[A-Za-z0-9_-]{10,128}$/.test(x)))].slice(0, 200);
  const requestId = String(body.request_id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  if (!ids.length || !requestId) return json(400, { error: "file_ids and request_id required" });
  const already = await indexedIds(ids);
  const todo = ids.filter((x) => !already.has(x));
  if (body.action === "status") {
    const run = await findRun(requestId);
    return json(200, { indexed: [...already], todo, run: run ? { status: run.status, conclusion: run.conclusion, url: run.html_url, created_at: run.created_at } : null });
  }
  if (!todo.length) return json(200, { dispatched: false, indexed: [...already], todo: [], reason: "already indexed" });
  const existing = await findRun(requestId);
  if (existing && existing.status !== "completed") return json(200, { dispatched: false, deduped: true, indexed: [...already], todo, run: { status: existing.status, url: existing.html_url } });
  const r = await gh("/repos/" + motionRepo() + "/actions/workflows/" + WF + "/dispatches", { method: "POST", body: JSON.stringify({ ref: "main", inputs: { file_ids: todo.join(","), request_id: requestId } }) });
  if (r.status !== 204) { const t = await r.text(); return json(502, { error: "Could not start indexing (" + r.status + ").", detail: t.slice(0, 300) }); }
  return json(200, { dispatched: true, indexed: [...already], todo, request_id: requestId });
}
