// One place for "which render engine, which version".
// Every default is the value that was hard-coded before, so with no
// settings added, nothing changes.
//
//   MOTION_REPO    render engine repo        (default contact200/datethemoment-motion)
//   ARCHIVE_REPO   indexing repo             (default contact200/datethemoment-numbered-archive)
//   MOTION_REF     version for all styles    (default main = newest code)
//   STYLE_LOCKS    version per style, JSON   (default none)
//                  {"quote":"quote-v1","muse_fast":"travel-v1"}
//
// A locked style keeps rendering from its tag, whatever lands on main.
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/;

function setting(name, fallback, re) {
  const value = (process.env[name] || "").trim();
  if (!value) return fallback;
  if (!re.test(value)) throw new Error(`${name} is not valid`);
  return value;
}
export const motionRepo = () => setting("MOTION_REPO", "contact200/datethemoment-motion", REPO_RE);
export const archiveRepo = () => setting("ARCHIVE_REPO", "contact200/datethemoment-numbered-archive", REPO_RE);

// "reverse_engineer:quote", "quote:48213" (shuffle seed) and "quote-v2" (cut 2) are all "quote".
export function styleSlug(style) {
  return String(style || "").replace(/^reverse_engineer:/i, "").replace(/:\d+$/, "").replace(/-v[1-5]$/, "");
}

// A broken STYLE_LOCKS throws instead of quietly rendering from main,
// because that would undo every lock without anyone noticing.
export function engineRef(style) {
  const fallback = setting("MOTION_REF", "main", REF_RE);
  const raw = (process.env.STYLE_LOCKS || "").trim();
  if (!raw) return fallback;
  let locks;
  try { locks = JSON.parse(raw); } catch { throw new Error("STYLE_LOCKS is not valid JSON"); }
  if (!locks || typeof locks !== "object" || Array.isArray(locks)) throw new Error("STYLE_LOCKS must be a JSON object");
  const slug = styleSlug(style);
  if (!Object.hasOwn(locks, slug)) return fallback;
  if (typeof locks[slug] !== "string" || !REF_RE.test(locks[slug])) throw new Error(`STYLE_LOCKS has a bad version for ${slug}`);
  return locks[slug];
}

// Start a render. Returns { ok, status, runId }. runId lets the platform
// follow this exact run; it is null if GitHub does not send one.
export async function dispatchRender({ token, style, inputs }) {
  const send = (extra) => fetch(`https://api.github.com/repos/${motionRepo()}/actions/workflows/numbered-archive.yml/dispatches`, {
    method: "POST",
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
    body: JSON.stringify({ ref: engineRef(style), inputs, ...extra }),
    signal: AbortSignal.timeout(10000),
  });
  let res = await send({ return_run_details: true });
  // 422 means nothing started, so trying once more in the old form is safe.
  if (res.status === 422) res = await send({});
  let runId = null;
  if (res.status === 200) {
    const body = await res.json().catch(() => null);
    if (Number.isSafeInteger(body?.workflow_run_id)) runId = body.workflow_run_id;
  }
  return { ok: res.status === 200 || res.status === 204, status: res.status, runId };
}
