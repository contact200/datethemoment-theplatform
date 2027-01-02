// node --experimental-strip-types --test tests/profile-preview.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import { clubColor, firstLine, gaps, languageOf, plan, platformOf, topicOf } from "../src/lib/profilePreview.ts"
import { ago, allowed, cleanHandle, normalize } from "../supabase/functions/profile-preview/normalize.ts"

const item = (o = {}) => ({ video: false, clip: false, wide: true, caption: "", at: null, likes: 1, comments: 0, ...o })
const profile = (items) => ({ name: "Club", handle: "club", bio: "", followers: 1, posts: 1, items })
const fine = (n) => Array.from({ length: n }, () => ({ x: .5, y: .5, flat: .1, ok: true }))

test("no photo is ever used twice, whatever the club has", () => {
  for (let photos = 0; photos <= 20; photos++) for (let clips = 0; clips <= 9; clips++) for (let seed = 0; seed < 12; seed++) {
    const items = [...Array.from({ length: photos }, () => item()), ...Array.from({ length: clips }, () => item({ video: true, clip: true }))]
    const posts = plan(profile(items), fine(items.length), seed), used = posts.flatMap((p) => p.photos)
    assert.equal(new Set(used).size, used.length); assert.ok(used.every((n) => n !== undefined && items[n]))
    assert.ok(posts.length <= 9); if (items.length >= 3) assert.ok(posts.length % 3 === 0 && posts.length > 0, `${photos}+${clips}`)
    assert.equal(new Set(posts.map((p) => p.word)).size, posts.length)
    const need = { strip: 3, mosaic: 4, split: 2 }; for (const p of posts) if (need[p.design]) assert.equal(p.photos.length, need[p.design])
  }
})
test("pictures that failed to load are skipped", () => {
  const seen = fine(6); seen[2].ok = false
  assert.ok(!plan(profile(Array.from({ length: 6 }, () => item())), seen, 3).flatMap((p) => p.photos).includes(2))
  assert.deepEqual(plan(profile([]), [], 1), [])
})
test("words follow the post and the club's language", () => {
  assert.equal(topicOf("Tryouts are open!"), "join"); assert.equal(topicOf("Wisla vs Legion"), "match"); assert.equal(topicOf("hello"), "any")
  assert.equal(languageOf(["Dziękujemy za mecz, jest się z czego cieszyć"]), "pl"); assert.equal(languageOf(["Thanks for the game and the support"]), "en")
  assert.equal(firstLine("🔥 What a night for the U10s! #soccer\nmore"), "What a night for the U10s!"); assert.equal(firstLine("#a #b"), "")
})
test("gaps are counted from real dates", () => {
  const now = Date.now(), at = (d) => new Date(now - d * 864e5).toISOString()
  const out = gaps(profile([item({ at: at(10), caption: "A real caption here" }), item({ at: at(30), caption: "A real caption here" })]), now)
  assert.deepEqual(out, ["10 days since the last post", "A 20-day gap between two recent posts"])
})
test("club color is dark enough for white words", () => {
  assert.equal(clubColor([]), "#1d4ed8")
  const yellow = Array.from({ length: 400 }, () => [255, 220, 0, 255]).flat(); assert.match(clubColor(yellow), /^#[0-9a-f]{6}$/); assert.notEqual(clubColor(yellow), "#ffdc00")
})
test("handles and links", () => {
  assert.equal(cleanHandle("instagram", "https://www.instagram.com/my.club/?hl=en"), "my.club"); assert.equal(cleanHandle("tiktok", "https://tiktok.com/@club"), "club")
  assert.equal(cleanHandle("youtube", "youtube.com/@Club-TV/videos"), "Club-TV"); assert.equal(cleanHandle("instagram", "a b"), ""); assert.equal(cleanHandle("facebook", "../x"), "")
  assert.equal(platformOf("https://m.facebook.com/club"), "facebook"); assert.equal(platformOf("club"), null)
})
test("only the platforms' own hosts are fetched", () => {
  assert.ok(allowed("https://scontent-lga3-1.cdninstagram.com/a.jpg")); assert.ok(!allowed("http://scontent.cdninstagram.com/a")); assert.ok(!allowed("https://cdninstagram.com.evil.com/a")); assert.ok(!allowed("https://169.254.169.254/")); assert.ok(!allowed(""))
})
test("private, missing and empty profiles say so", () => {
  assert.match(normalize("instagram", "x", []).error, /couldn't find/); assert.match(normalize("instagram", "x", [{ username: "x", private: true }]).error, /private/); assert.match(normalize("instagram", "x", [{ username: "x", latestPosts: [] }]).error, /no public posts/)
})
test("instagram carousels give extra photos, and links never reach the page", () => {
  const out = normalize("instagram", "x", [{ username: "x", fullName: "X", latestPosts: [{ type: "Sidecar", displayUrl: "https://a.cdninstagram.com/1", childPosts: [{ displayUrl: "https://a.cdninstagram.com/1" }, { displayUrl: "https://a.cdninstagram.com/2", type: "Image" }] }, { type: "Video", displayUrl: "https://a.cdninstagram.com/3", videoUrl: "https://a.cdninstagram.com/3.mp4" }] }])
  assert.equal(out.profile.items.length, 3); assert.equal(out.media.items.length, 3); assert.ok(out.profile.items[1].clip && out.profile.items[2].extra); assert.ok(!JSON.stringify(out.profile).includes("http"))
  assert.equal(ago("3 weeks ago", Date.UTC(2027, 0, 22)).slice(0, 10), "2027-01-01")
})
