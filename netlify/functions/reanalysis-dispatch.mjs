// Re-analysis dispatch for Needs Analysis fast review.
// A passed section (stamped passed_for_reanalysis=true, status "queued" by
// the platform UI) is dispatched to the numbered-archive reanalyze-section
// workflow, which force-classifies it to a definitive code 0-14. This
// function is the only dispatch path: it verifies the caller, checks the
// section really is a stamped pass awaiting analysis, and sends exactly
// one section per call. No bulk dispatch.

const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 1000;
const SECTION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const DRIVE_FILE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;
const WORKFLOW_FILE = "reanalyze-section.yml";
const WORKFLOW_REPO = "contact200/datethemoment-numbered-archive";
const { SUPABASE_URL, SUPABASE_ANON_KEY, GH_WORKFLOW_DISPATCH_TOKEN } = process.env;

const rateLimitBuckets = new Map();

function json(statusCode, obj) {
return {
statusCode,
headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
body: JSON.stringify(obj),
};
}

function isPlainObject(value) {
return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(obj, keys) {
const actual = Object.keys(obj).sort();
const expected = [...keys].sort();
return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

async function verifySupabaseUser(token) {
const res = await fetch(SUPABASE_URL + "/auth/v1/user", {
headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token },
});
if (!res.ok) return null;
const user = await res.json().catch(() => null);
return user && typeof user.id === "string" && user.id ? user : null;
}

function rateLimited(userId) {
const now = Date.now();
const bucket = (rateLimitBuckets.get(userId) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
bucket.push(now);
rateLimitBuckets.set(userId, bucket);
return bucket.length > RATE_LIMIT;
}

function validatePayload(body) {
if (!isPlainObject(body) || !exactKeys(body, ["section_id", "drive_file_id", "start_s", "end_s"])) return null;
const { section_id, drive_file_id, start_s, end_s } = body;
if (typeof section_id !== "string" || !SECTION_ID_RE.test(section_id)) return null;
if (typeof drive_file_id !== "string" || !DRIVE_FILE_ID_RE.test(drive_file_id)) return null;
if (typeof start_s !== "number" || !Number.isFinite(start_s) || start_s < 0) return null;
if (typeof end_s !== "number" || !Number.isFinite(end_s) || end_s <= start_s) return null;
if (end_s - start_s > 900) return null;
return { section_id, drive_file_id, start_s, end_s };
}

async function fetchSection(token, sectionId) {
const select = "id,drive_file_id,start_s,end_s,code,passed_for_reanalysis,reanalysis_status";
const url = SUPABASE_URL + "/rest/v1/archive_sections?id=eq." + encodeURIComponent(sectionId) + "&select=" + select;
const res = await fetch(url, {
headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token, Accept: "application/json" },
});
if (res.status === 400) return { migrationMissing: true };
if (!res.ok) return { failed: true };
const rows = await res.json().catch(() => null);
if (!Array.isArray(rows)) return { failed: true };
return { row: rows[0] || null };
}

export async function handler(event) {
if (event.httpMethod !== "POST") {
return json(405, { ok: false, error: "Method not allowed." });
}
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !GH_WORKFLOW_DISPATCH_TOKEN) {
return json(500, { ok: false, error: "Re-analysis dispatch is not configured." });
}
const authHeader = event.headers.authorization || event.headers.Authorization || "";
const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
if (!token) return json(401, { ok: false, error: "Sign in to dispatch re-analysis." });
const user = await verifySupabaseUser(token);
if (!user) return json(401, { ok: false, error: "Sign in to dispatch re-analysis." });
if (rateLimited(user.id)) {
return json(429, { ok: false, error: "Too many re-analysis dispatches. Wait a minute and try again." });
}
const rawBody = event.body || "";
if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
return json(413, { ok: false, error: "Request too large." });
}
let parsed;
try {
parsed = JSON.parse(rawBody);
} catch {
return json(400, { ok: false, error: "Invalid request." });
}
const payload = validatePayload(parsed);
if (!payload) return json(400, { ok: false, error: "Invalid request." });

const found = await fetchSection(token, payload.section_id);
if (found.migrationMissing) {
return json(503, { ok: false, error: "Re-analysis is not set up yet (database migration not applied)." });
}
if (found.failed) {
return json(502, { ok: false, error: "Could not verify the section. Try again." });
}
const row = found.row;
if (!row) return json(404, { ok: false, error: "Section not found." });
if (row.code !== 15) {
return json(409, { ok: false, error: "This section already has a definitive code." });
}
if (row.passed_for_reanalysis !== true) {
return json(409, { ok: false, error: "This section was not passed for re-analysis." });
}
if (row.reanalysis_status === "dispatched" || row.reanalysis_status === "done") {
return json(409, { ok: false, error: "This section was already sent for re-analysis." });
}
if (row.drive_file_id !== payload.drive_file_id) {
return json(400, { ok: false, error: "Section does not match the requested file." });
}
if (Math.abs(Number(row.start_s) - payload.start_s) > 0.001 || Math.abs(Number(row.end_s) - payload.end_s) > 0.001) {
return json(400, { ok: false, error: "Section does not match the requested range." });
}

const dispatch = await fetch(
"https://api.github.com/repos/" + WORKFLOW_REPO + "/actions/workflows/" + WORKFLOW_FILE + "/dispatches",
{
method: "POST",
headers: {
Accept: "application/vnd.github+json",
"X-GitHub-Api-Version": "2022-11-28",
Authorization: "Bearer " + GH_WORKFLOW_DISPATCH_TOKEN,
"Content-Type": "application/json",
},
body: JSON.stringify({
ref: "main",
inputs: {
section_id: row.id,
drive_file_id: row.drive_file_id,
start_s: String(row.start_s),
end_s: String(row.end_s),
force_classify: "true",
},
}),
},
);
if (dispatch.status !== 204) {
return json(502, { ok: false, error: "Re-analysis dispatch failed. Try again.", github_status: dispatch.status });
}
return json(202, { ok: true, section_id: row.id });
}
