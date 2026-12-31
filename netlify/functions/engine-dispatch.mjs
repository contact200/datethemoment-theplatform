// Server-side dispatch to the Make render webhook.
// The webhook URL and API key live only in Netlify server env
// (MAKE_RENDER_WEBHOOK_URL / MAKE_RENDER_WEBHOOK_API_KEY) and are
// never sent to the browser. Callers must present a Supabase
// session access token; payloads are allowlisted per style.

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_DRIVE_ITEMS = 1000;
const MAX_URLS_PER_KIND = 20;
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60 * 1000;
const hits = new Map();
const BATCH_ID_RE = /^[A-Za-z0-9-]{8,80}$/;
const DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;
const TEMPLATE_RE = /^[a-z0-9_-]{1,80}(:[0-9]{1,10})?$/;
const MIME_RE = /^(image|video)\/[a-z0-9.+-]+$/;

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
function isPlainObject(v) { return typeof v === 'object' && v !== null && !Array.isArray(v); }
function exactKeys(obj, allowed) { const k = Object.keys(obj); return k.length === allowed.length && k.every((x) => allowed.includes(x)); }
function isHttpUrl(v, max = 2048) {
  if (typeof v !== 'string' || !v || v.length > max) return false;
  try { const u = new URL(v); return u.protocol === 'https:' || u.protocol === 'http:'; } catch { return false; }
}
function isPipeUrlList(v) {
  if (typeof v !== 'string' || v.length > 20000) return false;
  if (v === '') return true;
  const parts = v.split('|');
  return parts.length <= MAX_URLS_PER_KIND && parts.every((p) => isHttpUrl(p));
}
function isEmptyUrlField(v) { return v === '' || (Array.isArray(v) && v.length === 0); }
function isDriveItemsB64(v) {
  if (typeof v !== 'string' || !v || v.length > 700000 || !/^[A-Za-z0-9+/_=-]+$/.test(v)) return false;
  let items;
  try { items = JSON.parse(Buffer.from(v, 'base64url').toString('utf8')); } catch { return false; }
  if (!Array.isArray(items) || items.length > MAX_DRIVE_ITEMS) return false;
  const perKind = { photo: 0, video: 0 };
  for (const item of items) {
    if (!isPlainObject(item) || !exactKeys(item, ['id', 'name', 'mime_type', 'kind', 'size_bytes'])) return false;
    if (typeof item.id !== 'string' || !DRIVE_ID_RE.test(item.id)) return false;
    if (typeof item.name !== 'string' || !item.name || item.name.length > 255) return false;
    if (typeof item.mime_type !== 'string' || !MIME_RE.test(item.mime_type)) return false;
    if (item.kind !== 'photo' && item.kind !== 'video') return false;
    if (item.kind === 'photo' && !item.mime_type.startsWith('image/')) return false;
    if (item.kind === 'video' && !item.mime_type.startsWith('video/')) return false;
    if (item.size_bytes !== null && (!Number.isSafeInteger(item.size_bytes) || item.size_bytes < 0 || item.size_bytes > 20000000000)) return false;
    perKind[item.kind] += 1;
    if (perKind[item.kind] > MAX_DRIVE_ITEMS) return false;
  }
  return true;
}
// GitHub takes about 65,000 characters per run. A big pick is sent as ids only
// (photos keep their type, which the engine needs); the rest is looked up there.
export function fitForGitHub(b64) {
  if (b64.length <= 40000) return b64;
  const items = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
  return Buffer.from(JSON.stringify(items.map((i) => i.kind === 'photo' ? { id: i.id, mime_type: i.mime_type } : i.id))).toString('base64url');
}
function isShortText(v, max) { return typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v); }
function validatePayload(p) {
  if (!isPlainObject(p)) return false;
  if (typeof p.batch_id !== 'string' || !BATCH_ID_RE.test(p.batch_id)) return false;
  switch (p.style) {
    case 'content_engine':
      return exactKeys(p, ['style', 'mode', 'batch_id', 'photo_urls', 'video_urls', 'drive_items_b64']) && p.mode === 'plan' && isPipeUrlList(p.photo_urls) && isPipeUrlList(p.video_urls) && isDriveItemsB64(p.drive_items_b64);
    case 'reverse_engineer':
      return exactKeys(p, ['style', 'mode', 'batch_id', 'reference_url', 'video_urls', 'style_name', 'notes']) && p.mode === 'analyze' && isHttpUrl(p.reference_url) && p.video_urls === p.reference_url && isShortText(p.style_name, 120) && p.style_name.length > 0 && isShortText(p.notes, 2000);
    case 'numbered_archive': {
      const base = ['style', 'mode', 'style_name', 'batch_id', 'photo_urls', 'video_urls', 'drive_items_b64', 'auto_render', 'variations'];
      const keysOk = exactKeys(p, base) || exactKeys(p, [...base, 'diagnostic']) || exactKeys(p, [...base, 'notes']) || exactKeys(p, [...base, 'diagnostic', 'notes']);
      const notesOk = p.notes === undefined || (typeof p.notes === 'string' && p.notes.length <= 60000 && !/[\u0000-\u001f\u007f]/.test(p.notes));
      const driveOk = p.drive_items_b64 === '' || isDriveItemsB64(p.drive_items_b64);
      return keysOk && notesOk && p.mode === 'plan' && typeof p.style_name === 'string' && TEMPLATE_RE.test(p.style_name) && isEmptyUrlField(p.photo_urls) && isEmptyUrlField(p.video_urls) && driveOk && p.auto_render === true && [1, 3, 5].includes(p.variations) && (p.variations === 1 || p.style_name !== 'all_versions');
    }
    default:
      return false;
  }
}
async function verifySupabaseUser(token) {
  const base = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!base || !key) return null;
  let res;
  try {
    res = await fetch(`${base.replace(/\/+$/, '')}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
  } catch { return null; }
  if (!res.ok) return null;
  const user = await res.json().catch(() => null);
  return user && typeof user.id === 'string' && user.id ? user.id : null;
}
function rateLimited(userId) {
  const now = Date.now();
  const recent = (hits.get(userId) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) { hits.set(userId, recent); return true; }
  recent.push(now);
  hits.set(userId, recent);
  if (hits.size > 1000) hits.delete(hits.keys().next().value);
  return false;
}
export default async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return json(401, { ok: false, error: 'unauthorized' });
  const userId = await verifySupabaseUser(token);
  if (!userId) return json(401, { ok: false, error: 'unauthorized' });
  if (rateLimited(userId)) return json(429, { ok: false, error: 'rate_limited' });
  const raw = await req.text();
  if (!raw || raw.length > MAX_BODY_BYTES) return json(400, { ok: false, error: 'invalid_payload' });
  let payload;
  try { payload = JSON.parse(raw); } catch { return json(400, { ok: false, error: 'invalid_payload' }); }
  if (!validatePayload(payload)) return json(400, { ok: false, error: 'invalid_payload' });
  if (payload.style === 'numbered_archive') {     /* Make body 422s on numbered-archive inputs and drops variations (motion PR #317). */     const ghToken = process.env.GH_WORKFLOW_DISPATCH_TOKEN;     if (!ghToken) return json(503, { ok: false, error: 'dispatch_not_configured' });     let gh;     try {       gh = await fetch('https://api.github.com/repos/contact200/datethemoment-motion/actions/workflows/numbered-archive.yml/dispatches', {         method: 'POST',         headers: { Authorization: `Bearer ${ghToken}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' },         body: JSON.stringify({ ref: 'main', inputs: { batch_id: payload.batch_id, drive_items_b64: fitForGitHub(payload.drive_items_b64), style_name: payload.style_name, notes: payload.notes || '', variations: String(payload.variations), diagnostic: String(Boolean(payload.diagnostic)) } }),       });     } catch { return json(502, { ok: false, error: 'dispatch_failed' }); }     if (!gh.ok) return json(502, { ok: false, error: 'dispatch_failed' });     return json(202, { ok: true });   }   const webhookUrl = process.env.MAKE_RENDER_WEBHOOK_URL;
  const apiKey = process.env.MAKE_RENDER_WEBHOOK_API_KEY;
  if (!webhookUrl || !apiKey || !webhookUrl.startsWith('https://')) return json(503, { ok: false, error: 'dispatch_not_configured' });
  let upstream;
  try {
    upstream = await fetch(webhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-make-apikey': apiKey }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  } catch { return json(502, { ok: false, error: 'dispatch_failed' }); }
  if (!upstream.ok) return json(502, { ok: false, error: 'dispatch_failed' });
  return json(202, { ok: true });
};
