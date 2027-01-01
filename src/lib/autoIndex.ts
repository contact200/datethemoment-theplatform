// Auto-index-on-demand: chosen Drive files that are not indexed yet are pushed
// to the front of indexing (scoped priority run), then the caller proceeds.
import { useSyncExternalStore } from "react";
import { supabase } from "./supabase";
export type DriveFileRef = { id: string; name: string };
export type FailedFile = DriveFileRef & { reason: string };
export type EnsureResult = { indexed: DriveFileRef[]; failed: FailedFile[]; skipped: DriveFileRef[]; requestId: string | null; runUrl: string | null };

// Clips a video is waiting on right now, by who is waiting, so they can be
// skipped from the page while the wait is running.
type Wait = { files: DriveFileRef[]; skipped: Set<string>; wake: () => void };
const waits = new Map<string, Wait>(), watchers = new Set<() => void>(), NONE: DriveFileRef[] = [];
const tellWatchers = () => watchers.forEach((w) => w());
const watch = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
export const useWaiting = (id: string) => useSyncExternalStore(watch, () => waits.get(id)?.files ?? NONE);
export function skipFiles(id: string, ids: string[]) {
  const w = waits.get(id); if (!w) return;
  ids.forEach((x) => w.skipped.add(x));
  w.files = w.files.filter((f) => !w.skipped.has(f.id));
  tellWatchers(); w.wake();
}
function requestIdFor(ids: string[]) {
  let h = 5381; const s = [...ids].sort().join(",");
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return "req-" + h.toString(36) + "-" + ids.length;
}
export const indexedSet = (ids: string[]) => lookUp(ids, false);
// Throws when the lookup fails, instead of reporting every file as not indexed.
export const indexedStrict = (ids: string[]) => lookUp(ids, true);
async function lookUp(ids: string[], strict: boolean) {
  // Chunk + page: a bare query caps at 1000 section rows, so a 129-file
  // pool looked partly unindexed and indexed files got dropped from runs.
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase!.from("archive_sections").select("drive_file_id")
        .in("drive_file_id", chunk).range(from, from + 999);
      if (error && strict) throw error;
      for (const r of data || []) out.add((r as any).drive_file_id as string);
      if (!data || data.length < 1000) break;
    }
  }
  return out;
}
async function callFn(body: any) {
  const { data } = await supabase!.auth.getSession();
  const token = data.session?.access_token;
  const r = await fetch("/.netlify/functions/priority-index", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Indexing request failed.");
  return d;
}
export async function ensureIndexed(files: DriveFileRef[], onStatus: (msg: string) => void, waitId = "", timeoutMs = 25 * 60 * 1000): Promise<EnsureResult> {
  const uniq = [...new Map(files.map((f) => [f.id, f])).values()];
  const ids = uniq.map((f) => f.id);
  let done = await indexedSet(ids);
  const missing = uniq.filter((f) => !done.has(f.id));
  if (!missing.length) return { indexed: uniq, failed: [], skipped: [], requestId: null, runUrl: null };
  const wait: Wait = { files: missing, skipped: new Set(), wake: () => {} };
  if (waitId) { waits.set(waitId, wait); tellWatchers(); }
  // A skipped clip is never waited on again, and is left out even if it finishes meanwhile.
  const open = () => missing.filter((f) => !done.has(f.id) && !wait.skipped.has(f.id));
  const nap = () => new Promise<void>((r) => { const t = setTimeout(r, 15000); wait.wake = () => { clearTimeout(t); r(); }; });
  const requestId = requestIdFor(missing.map((f) => f.id));
  let runUrl: string | null = null;
  const result = (reason: string): EnsureResult => ({ indexed: uniq.filter((f) => done.has(f.id) && !wait.skipped.has(f.id)), failed: open().map((f) => ({ ...f, reason })), skipped: missing.filter((f) => wait.skipped.has(f.id)), requestId, runUrl });
  try {
    onStatus("Indexing " + missing.length + (missing.length === 1 ? " file" : " files") + "…");
    // Dispatch in batches: the server caps one request at 50 file ids, so a
    // big pool used to index only its first slice and silently skip the rest.
    const batches: string[][] = [];
    for (let i = 0; i < missing.length; i += 50) batches.push(missing.slice(i, i + 50).map((f) => f.id));
    const batchIds = batches.map((_, i) => requestId + "-" + i);
    try {
      for (let i = 0; i < batches.length && open().length; i++) {
        const d = await callFn({ action: "dispatch", file_ids: batches[i], request_id: batchIds[i] });
        runUrl = d.run?.url || runUrl;
      }
    } catch (e: any) { return result(e.message || "Could not start indexing."); }
    const started = Date.now();
    while (open().length && Date.now() - started < timeoutMs) {
      await nap();
      if (!open().length) break;
      done = await indexedSet(ids);
      const still = open();
      wait.files = still; tellWatchers();
      if (!still.length) break;
      let run: any = null;
      try {
        const runs: any[] = [];
        for (let i = 0; i < batches.length; i++) {
          const s = await callFn({ action: "status", file_ids: batches[i], request_id: batchIds[i] });
          if (s.run) runs.push(s.run);
          runUrl = s.run?.url || runUrl;
        }
        run = runs.length && runs.every((r) => r.status === "completed")
          ? { status: "completed", conclusion: runs.every((r) => r.conclusion === "success") ? "success" : "failure" }
          : runs.find((r) => r.status === "queued") || runs[0] || null;
      } catch { /* keep polling sections */ }
      const left = open().length, wanted = missing.length - wait.skipped.size;
      if (!left) break;
      onStatus("Indexing " + left + (left === 1 ? " file" : " files") + "… (" + Math.max(0, wanted - left) + "/" + wanted + " ready)" + (run?.status === "queued" ? " — queued" : ""));
      if (run && run.status === "completed") {
        done = await indexedSet(ids);
        return result(run.conclusion === "success" ? "Indexing finished but this file could not be indexed (it may be unreadable or not a supported video)." : "Indexing run " + (run.conclusion || "failed") + ".");
      }
    }
    return result("Indexing timed out — it may still finish in the background.");
  } finally { if (waitId && waits.get(waitId) === wait) { waits.delete(waitId); tellWatchers(); } }
}
// Why nothing is left to make a video from.
export const noneLeft = (r: EnsureResult) => failedNotice(r.failed).replace(/ Continuing without (it|them)\.$/, "") || (r.skipped.length ? "You skipped every clip, so nothing was made. Add clips that are ready." : "None of those clips could be read.");
export function failedNotice(failed: FailedFile[]) {
  if (!failed.length) return "";
  return "Could not index: " + failed.map((f) => f.name + " (" + f.reason + ")").join("; ") + ". Continuing without " + (failed.length === 1 ? "it" : "them") + ".";
}
