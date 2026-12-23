// Auto-index-on-demand: chosen Drive files that are not indexed yet are pushed
// to the front of indexing (scoped priority run), then the caller proceeds.
import { supabase } from "./supabase";
export type DriveFileRef = { id: string; name: string };
export type FailedFile = DriveFileRef & { reason: string };
export type EnsureResult = { indexed: DriveFileRef[]; failed: FailedFile[]; requestId: string | null; runUrl: string | null };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function requestIdFor(ids: string[]) {
  let h = 5381; const s = [...ids].sort().join(",");
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return "req-" + h.toString(36) + "-" + ids.length;
}
export async function indexedSet(ids: string[]) {
  // Chunk + page: a bare query caps at 1000 section rows, so a 129-file
  // pool looked partly unindexed and indexed files got dropped from runs.
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase!.from("archive_sections").select("drive_file_id")
        .in("drive_file_id", chunk).range(from, from + 999);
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
export async function ensureIndexed(files: DriveFileRef[], onStatus: (msg: string) => void, timeoutMs = 25 * 60 * 1000): Promise<EnsureResult> {
  const uniq = [...new Map(files.map((f) => [f.id, f])).values()];
  const ids = uniq.map((f) => f.id);
  let done = await indexedSet(ids);
  let missing = uniq.filter((f) => !done.has(f.id));
  if (!missing.length) return { indexed: uniq, failed: [], requestId: null, runUrl: null };
  const requestId = requestIdFor(missing.map((f) => f.id));
  onStatus("Indexing " + missing.length + (missing.length === 1 ? " file" : " files") + "…");
  let runUrl: string | null = null;
  // Dispatch in batches: the server caps one request at 50 file ids, so a
  // big pool used to index only its first slice and silently skip the rest.
  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += 50) batches.push(missing.slice(i, i + 50).map((f) => f.id));
  const batchIds = batches.map((_, i) => requestId + "-" + i);
  try {
    for (let i = 0; i < batches.length; i++) {
      const d = await callFn({ action: "dispatch", file_ids: batches[i], request_id: batchIds[i] });
      runUrl = d.run?.url || runUrl;
    }
  } catch (e: any) { return { indexed: uniq.filter((f) => done.has(f.id)), failed: missing.map((f) => ({ ...f, reason: e.message || "Could not start indexing." })), requestId, runUrl }; }
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    await sleep(15000);
    done = await indexedSet(ids);
    const still = missing.filter((f) => !done.has(f.id));
    const readyCount = missing.length - still.length;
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
    onStatus("Indexing " + still.length + (still.length === 1 ? " file" : " files") + "… (" + readyCount + "/" + missing.length + " ready)" + (run?.status === "queued" ? " — queued" : ""));
    if (run && run.status === "completed") {
      done = await indexedSet(ids);
      const failedNow = missing.filter((f) => !done.has(f.id));
      return { indexed: uniq.filter((f) => done.has(f.id)), failed: failedNow.map((f) => ({ ...f, reason: run.conclusion === "success" ? "Indexing finished but this file could not be indexed (it may be unreadable or not a supported video)." : "Indexing run " + (run.conclusion || "failed") + "." })), requestId, runUrl };
    }
  }
  done = await indexedSet(ids);
  const failed = missing.filter((f) => !done.has(f.id)).map((f) => ({ ...f, reason: "Indexing timed out — it may still finish in the background." }));
  return { indexed: uniq.filter((f) => done.has(f.id)), failed, requestId, runUrl };
}
export function failedNotice(failed: FailedFile[]) {
  if (!failed.length) return "";
  return "Could not index: " + failed.map((f) => f.name + " (" + f.reason + ")").join("; ") + ". Continuing without " + (failed.length === 1 ? "it" : "them") + ".";
}
