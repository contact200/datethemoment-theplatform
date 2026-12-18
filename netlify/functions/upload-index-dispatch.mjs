// Direct upload lane (Dec 18, 2026): server-side trigger for the upload-index workflow.
// The platform calls this function after a batch of files has been uploaded to the
// private dtm-uploads bucket. It verifies the caller's Supabase session, checks the
// batch belongs to that caller, then dispatches the upload-index workflow in
// contact200/datethemoment-numbered-archive via the GitHub API. The GitHub token lives only in
// the Netlify environment variable GH_WORKFLOW_DISPATCH_TOKEN and is never exposed to
// the browser. This function never touches Make, Receiver or Google Drive.
//
// Request body (JSON):
//   { batch_id: string, template: string, bucket: "dtm-uploads", file_ids: string[] }
// Response: 202 { ok: true, batch_id } when GitHub accepts the dispatch.

const MAX_BODY_BYTES = 64 * 1024;
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60 * 1000;
const BATCH_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const FILE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;
const TEMPLATE_RE = /^[a-z0-9_-]{1,80}(:[0-9]{1,10})?$/;
const UPLOAD_BUCKET = "dtm-uploads";
const WORKFLOW_FILE = "upload-index.yml";
const WORKFLOW_REPO = "contact200/datethemoment-numbered-archive";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const GITHUB_TOKEN = process.env.GH_WORKFLOW_DISPATCH_TOKEN;

const hits = new Map();

function json(statusCode, obj) {
  return {
    statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(obj),
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(obj, keys) {
  const actual = Object.keys(obj);
  return actual.length === keys.length && keys.every((k) => actual.includes(k));
}

async function verifySupabaseUser(token) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!res.ok) return null;
    const user = await res.json();
    return user?.id ? user.id : null;
  } catch {
    return null;
  }
}

// The caller must own the batch. Row-level security on dtm_upload_batches only
// returns the row when its user_id matches the caller's token, so a caller can only
// dispatch indexing for their own uploads.
async function ownsBatch(token, batchId) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const url = `${SUPABASE_URL}/rest/v1/dtm_upload_batches?batch_id=eq.${encodeURIComponent(batchId)}&select=user_id`;
    const res = await fetch(url, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!res.ok) return false;
    const rows = await res.json();
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}

function rateLimited(userId) {
  const now = Date.now();
  const windowStart = now - RATE_WINDOW_MS;
  const timestamps = (hits.get(userId) ?? []).filter((ts) => ts > windowStart);
  if (timestamps.length >= RATE_LIMIT) return true;
  timestamps.push(now);
  hits.set(userId, timestamps);
  return false;
}

function validatePayload(body) {
  if (!isPlainObject(body)) return "payload must be a JSON object";
  if (!exactKeys(body, ["batch_id", "template", "bucket", "file_ids"])) {
    return "payload must have exactly batch_id, template, bucket and file_ids";
  }
  if (typeof body.batch_id !== "string" || !BATCH_ID_RE.test(body.batch_id)) {
    return "batch_id is invalid";
  }
  if (typeof body.template !== "string" || !TEMPLATE_RE.test(body.template)) {
    return "template is invalid";
  }
  if (body.bucket !== UPLOAD_BUCKET) return "bucket must be dtm-uploads";
  if (
    !Array.isArray(body.file_ids) ||
    body.file_ids.length < 1 ||
    body.file_ids.length > 20 ||
    body.file_ids.some((id) => typeof id !== "string" || !FILE_ID_RE.test(id))
  ) {
    return "file_ids must be 1-20 upload file ids";
  }
  return null;
}

export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return json(405, { ok: false, error: "method_not_allowed" });
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !GITHUB_TOKEN) {
    return json(500, { ok: false, error: "server_not_configured" });
  }
  const authHeader = event.headers.authorization || event.headers.Authorization;
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token) return json(401, { ok: false, error: "unauthorized" });

  const userId = await verifySupabaseUser(token);
  if (!userId) return json(401, { ok: false, error: "unauthorized" });
  if (rateLimited(userId)) return json(429, { ok: false, error: "rate_limited" });

  const bodyString = event.body ?? "";
  if (Buffer.byteLength(bodyString) > MAX_BODY_BYTES) {
    return json(413, { ok: false, error: "payload_too_large" });
  }
  let body;
  try {
    body = JSON.parse(bodyString);
  } catch {
    return json(400, { ok: false, error: "invalid_json" });
  }
  const validationError = validatePayload(body);
  if (validationError) return json(400, { ok: false, error: validationError });

  if (!(await ownsBatch(token, body.batch_id))) {
    return json(403, { ok: false, error: "batch_not_found" });
  }

  let ghRes;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    ghRes = await fetch(
      `https://api.github.com/repos/${WORKFLOW_REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
      {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ref: "main",
          inputs: {
            batch_id: body.batch_id,
            template: body.template,
            bucket: body.bucket,
            file_ids: JSON.stringify(body.file_ids),
          },
        }),
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
  } catch {
    return json(502, { ok: false, error: "index_dispatch_failed" });
  }
  if (ghRes.status !== 204) {
    return json(502, { ok: false, error: "index_dispatch_failed", github_status: ghRes.status });
  }
  return json(202, { ok: true, batch_id: body.batch_id });
}
