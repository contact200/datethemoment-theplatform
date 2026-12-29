// Run: npm test. No network: GitHub and Supabase are faked.
import test from "node:test";
import assert from "node:assert/strict";
Object.assign(process.env, { SUPABASE_URL: "https://sb.test", SUPABASE_ANON_KEY: "k", GH_WORKFLOW_DISPATCH_TOKEN: "t" });
const { engineRef, styleSlug, motionRepo, archiveRepo } = await import("../netlify/lib/engine-config.mjs");
const engine = (await import("../netlify/functions/engine-dispatch.mjs")).default;
const status = (await import("../netlify/functions/run-status.mjs")).default;
const again = (await import("../netlify/functions/render-again-dispatch.mjs")).handler;

let calls = [], github = () => new Response(null, { status: 204 });
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  if (url.includes("/auth/v1/user")) return Response.json({ id: "u" + Math.random() });
  if (url.includes("api.github.com")) { const c = { url, body: opts.body ? JSON.parse(opts.body) : null }; calls.push(c); return github(c); }
  if (url.includes("dtm_render_batches") && !opts.method) return Response.json([{ source: "drive", template: "quote", file_ids: ["abcdefghijk"] }]);
  return Response.json([]);
};
function reset(env = {}) { calls = []; github = () => new Response(null, { status: 204 }); for (const k of ["STYLE_LOCKS", "MOTION_REF", "MOTION_REPO", "ARCHIVE_REPO"]) delete process.env[k]; Object.assign(process.env, env); }
const items = Buffer.from(JSON.stringify([{ id: "abcdefghijk", name: "a.mp4", mime_type: "video/mp4", kind: "video", size_bytes: 1 }])).toString("base64url");
const payload = (style_name, extra = {}) => ({ style: "numbered_archive", mode: "plan", style_name, batch_id: "archive-12345678", photo_urls: [], video_urls: [], drive_items_b64: items, auto_render: true, variations: 1, ...extra });
const create = (p) => engine(new Request("https://x/", { method: "POST", headers: { authorization: "Bearer a" }, body: JSON.stringify(p) }));

test("no settings: same repo, workflow, version and inputs as before", async () => {
  reset();
  const res = await create(payload("quote", { notes: "n", diagnostic: false }));
  assert.equal(res.status, 202);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.github.com/repos/contact200/datethemoment-motion/actions/workflows/numbered-archive.yml/dispatches");
  assert.equal(calls[0].body.ref, "main");
  assert.deepEqual(calls[0].body.inputs, { batch_id: "archive-12345678", drive_items_b64: items, style_name: "quote", notes: "n", variations: "1", diagnostic: "false" });
  assert.equal(archiveRepo(), "contact200/datethemoment-numbered-archive");
});
test("a locked style uses its tag, shuffled or not; others stay on main", async () => {
  reset({ STYLE_LOCKS: '{"quote":"quote-v1"}' });
  await create(payload("quote")); await create(payload("quote:4821")); await create(payload("highlight"));
  assert.deepEqual(calls.map((c) => c.body.ref), ["quote-v1", "quote-v1", "main"]);
  assert.equal(styleSlug("reverse_engineer:quote:7"), "quote");
  assert.equal(engineRef("quote-v3"), "quote-v1");
});
test("broken lock settings stop the render instead of using main", async () => {
  for (const bad of ["{oops", "[]", '{"quote":"a b"}', '{"quote":7}']) {
    reset({ STYLE_LOCKS: bad });
    assert.equal((await create(payload("quote"))).status, 502, bad);
    assert.equal(calls.length, 0, bad);
  }
});
test("run id is passed back, and a 422 falls back to the old request", async () => {
  reset(); github = () => Response.json({ workflow_run_id: 99 });
  assert.equal((await (await create(payload("quote"))).json()).run_id, 99);
  reset(); github = (c) => new Response(null, { status: c.body.return_run_details ? 422 : 204 });
  const res = await create(payload("quote"));
  assert.equal(res.status, 202); assert.equal((await res.json()).run_id, null); assert.equal(calls.length, 2);
  reset(); github = () => new Response(null, { status: 404 });
  assert.equal((await create(payload("quote"))).status, 502);
});
test("Reject & fix it renders on the locked version", async () => {
  reset({ STYLE_LOCKS: '{"quote":"quote-v1"}' });
  const res = await again({ httpMethod: "POST", headers: { authorization: "Bearer a" }, body: JSON.stringify({ source_batch_id: "b1", template: "quote", feedback: "slower" }) });
  assert.equal(res.statusCode, 202);
  assert.equal(calls[0].body.ref, "quote-v1");
  assert.equal(calls[0].body.inputs.fix_of_batch_id, "b1");
});
test("status follows the exact run, and still works by time without an id", async () => {
  const get = async (q) => (await status(new Request("https://x/?" + q, { headers: { authorization: "Bearer a" } }))).json();
  reset(); github = (c) => { assert.match(c.url, /\/actions\/runs\/99$/); return Response.json({ status: "completed", conclusion: "failure", head_branch: "quote-v1" }); };
  const one = await get("since=1&run_id=99"); assert.equal(one.state, "failed"); assert.equal(one.version, "quote-v1");
  const at = Date.now(); reset(); github = () => Response.json({ workflow_runs: [{ created_at: new Date(at).toISOString(), status: "completed", conclusion: "success" }] });
  assert.equal((await get("since=" + at)).state, "done");
});
test("a club copy can point at its own engine", () => {
  reset({ MOTION_REPO: "club/engine", MOTION_REF: "v3" });
  assert.equal(motionRepo(), "club/engine"); assert.equal(engineRef("quote"), "v3");
});
