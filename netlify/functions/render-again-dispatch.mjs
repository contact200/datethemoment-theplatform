// render-again-dispatch.mjs
// Server-side dispatch for "Render again": re-render the files/template of a
// rejected batch with the reviewer's feedback carried as the workflow `notes`
// input, so the render side receives it as its direction (NOTES env -> the
// renderer's `direction:` log line). The GitHub token lives only in the
// Netlify env var GH_WORKFLOW_DISPATCH_TOKEN.
import { randomUUID } from "node:crypto";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const WORKFLOW_FILE = "numbered-archive.yml";
const WORKFLOW_REPO = "contact200/datethemoment-motion";
const GITHUB_TOKEN = process.env.GH_WORKFLOW_DISPATCH_TOKEN;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_FEEDBACK_CHARS = 2000;
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60 * 1000;
const hits = new Map();
const BATCH_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function json(statusCode, obj) {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    body: JSON.stringify(obj),
  };
}
function isPlainObject(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }

async function verifySupabaseUser(token) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  return body?.id || body?.user?.id || null;
}

// Fetch the source batch row. PostgREST runs under RLS, so a row is returned
// only when the batch belongs to the caller.
async function fetchSourceBatch(token, batchId) {
  const url = `${SUPABASE_URL}/rest/v1/dtm_render_batches?batch_id=eq.${encodeURIComponent(batchId)}&select=source,template,file_ids`;
  const res = await fetch(url, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const rows = await res.json().catch(() => null);
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return rows[0];
}

async function insertRenderBatch(token, row) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/dtm_render_batches`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(row),
    signal: AbortSignal.timeout(5000),
  });
  return res.ok;
}

function encodeDriveItemsB64(fileIds) {
  const items = fileIds.map((id) => ({
    id,
    name: id,
    mime_type: "video/mp4",
    kind: "video",
    size_bytes: 0,
  }));
  return Buffer.from(JSON.stringify(items), "utf8").toString("base64url");
}

export async function handler(event) {
  if (event.httpMethod !== "POST") return json(405, { error: "method_not_allowed" });
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !GITHUB_TOKEN) {
    return json(500, { error: "render_again_not_configured" });
  }
  const auth = event.headers?.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return json(401, { error: "missing_token" });
  const userId = await verifySupabaseUser(token);
  if (!userId) return json(401, { error: "invalid_token" });
  const now = Date.now();
  const entries = hits.get(userId) || [];
  const recent = entries.filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) return json(429, { error: "rate_limited" });
  recent.push(now);
  hits.set(userId, recent);
  let body;
  try {
    if (typeof event.body !== "string" || event.body.length > MAX_BODY_BYTES) {
      return json(400, { error: "bad_body" });
    }
    body = JSON.parse(event.body);
  } catch {
    return json(400, { error: "bad_json" });
  }
  if (!isPlainObject(body)) return json(400, { error: "bad_payload" });
  const keys = Object.keys(body);
  if (keys.length !== 2 || !keys.includes("source_batch_id") || !keys.includes("feedback")) {
    return json(400, { error: "bad_payload" });
  }
  const sourceBatchId = body.source_batch_id;
  const feedback = body.feedback;
  if (typeof sourceBatchId !== "string" || !BATCH_ID_RE.test(sourceBatchId)) {
    return json(400, { error: "bad_source_batch_id" });
  }
  if (typeof feedback !== "string" || !feedback.trim() || feedback.length > MAX_FEEDBACK_CHARS) {
    return json(400, { error: "bad_feedback" });
  }
  const source = await fetchSourceBatch(token, sourceBatchId);
  if (!source || !Array.isArray(source.file_ids) || source.file_ids.length === 0) {
    return json(404, { error: "source_batch_not_found" });
  }
  if (source.source !== "drive" && source.source !== "upload") {
    return json(400, { error: "bad_source" });
  }
  const newBatchId = `archive-${randomUUID()}`;
  const feedbackText = feedback.trim();
  const inserted = await insertRenderBatch(token, {
    batch_id: newBatchId,
    user_id: userId,
    source: source.source,
    template: source.template,
    file_ids: source.file_ids,
    feedback: feedbackText,
    parent_batch_id: sourceBatchId,
    status: "rendering",
  });
  if (!inserted) return json(502, { error: "render_batch_record_failed" });
  const inputs = {
    drive_items_b64: encodeDriveItemsB64(source.file_ids),
    batch_id: newBatchId,
    style: "numbered_archive",
    style_name: source.template,
    mode: "plan",
    photo_urls: "[]",
    video_urls: "[]",
    notes: feedbackText,
    auto_render: "true",
  };
  const gh = await fetch(
    `https://api.github.com/repos/${WORKFLOW_REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "content-type": "application/json",
      },
      body: JSON.stringify({ ref: "main", inputs }),
      signal: AbortSignal.timeout(10000),
    },
  );
  if (gh.status !== 204) {
    return json(502, { error: "render_dispatch_failed", github_status: gh.status });
  }
  return json(202, { ok: true, batch_id: newBatchId, parent_batch_id: sourceBatchId });
}
