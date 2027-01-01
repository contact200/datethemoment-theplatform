// node --test tests/drive-list.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import { listUrl, readPage } from "../src/lib/driveList.ts"

const q = (...a) => new URL(listUrl(...a)).searchParams
test("lists one folder, a shared drive, or a search", () => {
  const root = q({ kind: "folder", id: "root", name: "" }, "", "videos")
  assert.match(root.get("q"), /^'root' in parents and trashed=false/); assert.ok(!root.get("q").includes("image/")); assert.equal(root.get("corpora"), "user")
  const team = q({ kind: "folder", id: "F", name: "", driveId: "D" }, "", "both", "next")
  assert.deepEqual([team.get("corpora"), team.get("driveId"), team.get("pageToken")], ["drive", "D", "next"]); assert.ok(team.get("q").includes("image/jpeg"))
  assert.match(q({ kind: "drives", id: "", name: "" }, "Mati's \\ game", "videos").get("q"), /^name contains 'Mati\\'s \\\\ game'/)
})
test("follows shortcuts and drops what can't be used", () => {
  const { entries, next } = readPage({ nextPageToken: "n", files: [
    { id: "a", name: "A.mp4", mimeType: "video/mp4", size: "5", videoMediaMetadata: { durationMillis: "61000" } },
    { id: "s1", name: "To A", mimeType: "application/vnd.google-apps.shortcut", shortcutDetails: { targetId: "a", targetMimeType: "video/mp4" } },
    { id: "s2", name: "Games", mimeType: "application/vnd.google-apps.shortcut", shortcutDetails: { targetId: "g", targetMimeType: "application/vnd.google-apps.folder" } },
    { id: "s3", name: "Notes", mimeType: "application/vnd.google-apps.shortcut", shortcutDetails: { targetId: "d", targetMimeType: "application/vnd.google-apps.document" } },
  ] }, "videos")
  assert.equal(next, "n"); assert.deepEqual(entries.map((e) => [e.id, e.folder, e.seconds, e.sizeBytes]), [["a", false, 61, 5], ["g", true, null, null]])
})
