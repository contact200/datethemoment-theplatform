// node --test tests/recreate.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import library, { ideaHubs } from "../netlify/functions/style-library.mjs"
import handler, { adInputs, progressFrom } from "../netlify/functions/recreate.mjs"

const step = (name, status, conclusion = null) => ({ name, status, conclusion })
process.env.SUPABASE_URL = "https://x.supabase.co"; process.env.SUPABASE_ANON_KEY = "k"; process.env.GH_WORKFLOW_DISPATCH_TOKEN = "t"
let sent = []
globalThis.fetch = async (url, init) => {
  if (String(url).includes("/auth/v1/user")) return new Response(JSON.stringify({ id: "u" }))
  sent.push([String(url), init?.body && JSON.parse(init.body)]); return new Response(null, { status: 204 })
}
const post = async (body, auth = "Bearer a") => { sent = []; return handler(new Request("https://p/x", { method: "POST", headers: { authorization: auth }, body: JSON.stringify(body) })) }

test("progress follows the workflow steps", () => {
  assert.equal(progressFrom({ status: "in_progress" }, [step("Get the video", "completed", "success"), step("Rebuild it", "in_progress")]).label, "Studying every frame and rebuilding it")
  assert.match(progressFrom({ status: "completed", conclusion: "failure" }, [step("Get the video", "completed", "failure")]).error, /could not be downloaded/)
  const limited = progressFrom({ status: "completed", conclusion: "failure" }, [step("Get the video", "completed", "failure"), step("Reason: limited", "completed", "success"), step("Reason: photos", "completed", "skipped")])
  assert.match(limited.error, /signed in/); assert.equal(limited.upload, true)
  const partly = progressFrom({ status: "completed", conclusion: "failure" }, [step("Save the draft", "completed", "success"), step("Try it with your footage", "completed", "failure")])
  assert.deepEqual([partly.state, partly.sample_failed], ["done", true])
})
test("starts a rebuild", async () => {
  const r = await post({ action: "create", reference: "https://www.instagram.com/p/abc/?img_index=1", name: "California", notes: "" })
  assert.equal(sent[0][1].inputs.follow, "look"); assert.equal(r.status, 202); assert.match(sent[0][0], /reverse-engineer\.yml/); assert.equal(sent[0][1].inputs.batch_id, (await r.json()).batch)
})
test("refuses bad requests", async () => {
  for (const b of [{ action: "create", reference: "file:///etc/passwd", name: "a" }, { action: "create", reference: "upload:../x/secret", name: "a" }, { action: "edit", id: "../a", name: "b" }, { action: "edit", id: "a" }, { action: "edit", id: "a", status: "gone" }, { action: "edit", id: "a", texts: { x: ["y"] } }, { action: "edit", id: "a", modes: { 0: "maybe" } }, { action: "edit", id: "a", voice: "../b" }, { action: "edit", id: "a", sound: "loud" }, { action: "create", reference: "https://a.b/c", name: "a", follow: "x" }]) { assert.equal((await post(b)).status, 400); assert.equal(sent.length, 0) }
  assert.equal((await post({ action: "edit", id: "a", name: "b" }, "")).status, 401)
})
test("renames and saves", async () => {
  assert.equal((await post({ action: "edit", id: "california", name: " West Coast ", status: "saved" })).status, 202)
  assert.deepEqual(JSON.parse(sent[0][1].inputs.change), { name: "West Coast", status: "saved" })
})
test("turns changing words on and off", async () => {
  assert.equal((await post({ action: "edit", id: "california", modes: { 0: "new", 1: "keep" }, voice: "travel" })).status, 202)
  assert.deepEqual(JSON.parse(sent[0][1].inputs.change), { modes: { 0: "new", 1: "keep" }, voice: "travel" })
})
test("one idea hub per voice with saved references", () => {
  const s = (voice, status) => ({ recreated: true, status, voice, idea: "x", changes: true })
  assert.deepEqual(ideaHubs([s("business", "saved"), s("business", "saved"), s("travel", "draft"), { id: "old" }]).map((x) => [x.id, /2 saved references/.test(x.description)]), [["idea_hub_business", true]])
})
test("an ad from a new reel is one run", async () => {
  const photo = "photo-reels/12345678-1234-1234-1234-123456789012.jpg", ad = { about: "3 months free", footage: "abc", photos: [photo], versions: 3 }
  assert.equal((await post({ action: "create", reference: "https://www.instagram.com/reel/abc/", name: "Ad", ad })).status, 202)
  assert.deepEqual([sent[0][1].inputs.about, sent[0][1].inputs.samples, sent[0][1].inputs.send], ["3 months free", "3", "false"])
  for (const bad of [{ ...ad, versions: 9 }, { ...ad, photos: ["../x"] }, { ...ad, footage: "a b" }, { ...ad, about: "x".repeat(501) }, { about: "", versions: 1 }, null]) assert.equal(adInputs(bad), null)
})
test("cancels only his own running request", async () => {
  const batch = "recreate-12345678-abcd", usual = globalThis.fetch, stopped = []; let status = "in_progress"
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("/runs?")) return new Response(JSON.stringify({ workflow_runs: [{ id: 1, display_title: "recreate other", status }, { id: 7, display_title: `recreate ${batch}`, status }] }))
    if (String(url).endsWith("/cancel")) { stopped.push(String(url)); return new Response(null, { status: 202 }) }
    return usual(url, init)
  }
  try {
    assert.equal((await post({ action: "cancel", batch })).status, 202); assert.match(stopped[0], /runs\/7\/cancel$/)
    status = "completed"; assert.equal((await post({ action: "cancel", batch })).status, 200); assert.equal(stopped.length, 1)
    assert.equal((await post({ action: "cancel", batch: "recreate-99999999" })).status, 409); assert.equal((await post({ action: "cancel", batch: "x" })).status, 400)
  } finally { globalThis.fetch = usual }
})

test("1000 clips fit in one GitHub run", async () => {
  const { fitForGitHub } = await import("../netlify/functions/engine-dispatch.mjs")
  const items = Array.from({ length: 1000 }, (_, i) => ({ id: "1AbCdEfGhIjKlMnOpQrStUvWxYz01" + String(i).padStart(4, "0"), name: `DSC_${i} long file name from the match.MOV`, mime_type: "video/quicktime", kind: "video", size_bytes: 123456789 }))
  const enc = (x) => Buffer.from(JSON.stringify(x)).toString("base64url")
  const out = fitForGitHub(enc(items))
  assert.ok(out.length < 60000, String(out.length)); assert.equal(JSON.parse(Buffer.from(out, "base64url")).length, 1000)
  assert.equal(fitForGitHub(enc(items.slice(0, 50))), enc(items.slice(0, 50)))
})

test("a rebuilt video is offered everywhere until it is removed", async () => {
  const usual = globalThis.fetch, recreation = { shots: [{ n: 30 }], fps: 30, width: 9, height: 16 }
  const styles = { made: { name: "Made", status: "draft", recreation }, kept: { name: "Kept", status: "saved", recreation }, gone: { name: "Gone", status: "hidden", recreation }, old: { name: "Old" } }
  globalThis.fetch = async (url) => String(url).includes("/auth/v1/user") ? new Response(JSON.stringify({ id: "u" }))
    : String(url).includes("/contents/") ? new Response(JSON.stringify(Object.keys(styles).map((id) => ({ type: "file", name: id + ".json", url: "https://x/" + id }))))
    : new Response(JSON.stringify(styles[String(url).split("/").pop()]))
  try {
    const r = await (await library(new Request("https://p/x", { headers: { authorization: "Bearer a" } }))).json()
    assert.deepEqual(r.styles.map((s) => s.id).sort(), ["kept", "made", "old"])
  } finally { globalThis.fetch = usual }
})
