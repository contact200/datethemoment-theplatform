// Direct upload lane (Dec 18, 2026): client helpers for uploading video files straight
// into the platform, without Google Drive. Files go to the private dtm-uploads bucket
// under <user_id>/uploads/<batch_id>/<file_id>-<name>, are recorded in the
// dtm_upload_batches / dtm_upload_files registry tables, and are indexed by the
// upload-index GitHub Actions workflow (triggered server-side through the
// upload-index-dispatch Netlify function). When every file in a batch is indexed, the
// render is dispatched through the existing engine-dispatch / Make route, exactly like
// a Drive reel, so the finished video lands in the platform previews + Telegram review.
import { supabase as supabaseClient } from "./supabase";
import { dispatchToEngine } from "./engine";
import { encodeDriveItemsB64, type DriveFootageItem } from "./driveFootage";
import { recordRenderBatch } from "./renderAgain";
import { moodboardNotes } from "./tasteProfile";
// Nullable in type only; narrow it once here.
const supabase = supabaseClient!;

export const UPLOAD_BUCKET = "dtm-uploads";
export const MAX_UPLOAD_FILES = 20;
// Matches the 2 GB per-item cap enforced by engine-dispatch.
export const MAX_UPLOAD_BYTES = 2_000_000_000;

export type UploadBatchStatus = "uploading" | "indexing" | "rendering" | "ready" | "error";

export interface UploadFileRecord {
  id: string;
  batch_id: string;
  bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  status: string;
  error: string | null;
  indexed_at: string | null;
}

export interface UploadBatch {
  batch_id: string;
  template: string;
  status: string;
  render_dispatched_at: string | null;
  error: string | null;
}

export function newUploadBatchId(): string {
  return `upload-${crypto.randomUUID()}`;
}

export function newUploadFileId(): string {
  // 'upl-<uuid>' passes the same id shape the render dispatch validates for drive
  // items (letters, digits, '-' and '_', 10-200 chars). The renderer never treats
  // it as a Drive id: archive_sections rows for it carry source = 'upload'.
  return `upl-${crypto.randomUUID()}`;
}

export function sanitiseFileName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120) || "video";
}

export async function getAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user?.id;
  if (!userId) throw new Error("Sign in to upload.");
  return userId;
}

// Upload one file to dtm-uploads and record it in the registry. The batch row is
// created (or kept) first so the file row can reference it.
export async function uploadOneFile(
  batchId: string,
  template: string,
  file: File
): Promise<UploadFileRecord> {
  const userId = await currentUserId();
  const fileId = newUploadFileId();
  const storagePath = `${userId}/uploads/${batchId}/${fileId}-${sanitiseFileName(file.name)}`;
  const { error: batchError } = await supabase.from("dtm_upload_batches").upsert(
    { batch_id: batchId, user_id: userId, template, status: "uploading" },
    { onConflict: "batch_id" }
  );
  if (batchError) throw new Error(`Could not start the upload batch: ${batchError.message}`);
  const { error: uploadError } = await supabase.storage
    .from(UPLOAD_BUCKET)
    .upload(storagePath, file, { contentType: file.type || "video/mp4", upsert: false });
  if (uploadError) throw new Error(`Upload failed for ${file.name}: ${uploadError.message}`);
  const { data, error } = await supabase
    .from("dtm_upload_files")
    .insert({
      id: fileId,
      batch_id: batchId,
      user_id: userId,
      bucket: UPLOAD_BUCKET,
      storage_path: storagePath,
      file_name: file.name,
      mime_type: file.type || null,
      size_bytes: file.size,
      status: "uploaded",
    })
    .select()
    .single();
  if (error || !data) {
    throw new Error(`Could not record the upload for ${file.name}: ${error?.message ?? "unknown error"}`);
  }
  return data as UploadFileRecord;
}

// Trigger indexing for a finished batch through the server-side dispatch function.
// The browser never talks to GitHub; the function holds the GitHub token.
export async function dispatchUploadIndex(batchId: string, template: string, fileIds: string[]): Promise<void> {
  const token = await getAccessToken();
  if (!token) throw new Error("Sign in to upload.");
  const res = await fetch("/.netlify/functions/upload-index-dispatch", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ batch_id: batchId, template, bucket: UPLOAD_BUCKET, file_ids: fileIds }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.ok) {
    throw new Error(
      body?.error ? `Indexing could not start: ${body.error}` : `Indexing could not start (HTTP ${res.status}).`
    );
  }
  await supabase
    .from("dtm_upload_batches")
    .update({ status: "indexing", updated_at: new Date().toISOString() })
    .eq("batch_id", batchId);
}

export async function fetchUploadFiles(batchId: string): Promise<UploadFileRecord[]> {
  const { data, error } = await supabase
    .from("dtm_upload_files")
    .select("*")
    .eq("batch_id", batchId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as UploadFileRecord[];
}

export async function fetchUploadBatch(batchId: string): Promise<UploadBatch | null> {
  const { data, error } = await supabase
    .from("dtm_upload_batches")
    .select("*")
    .eq("batch_id", batchId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data ?? null) as UploadBatch | null;
}

// Dispatch the render for an indexed batch through the existing engine-dispatch /
// Make route, exactly like a Drive reel. The claim (render_dispatched_at) is set
// first and only when it is still null, so a second poll tick or tab cannot
// dispatch the same batch twice. Returns null when the render was already claimed.
export async function dispatchUploadRender(
  batchId: string,
  template: string,
  files: UploadFileRecord[]
): Promise<{ runId: number | null } | null> {
  const now = new Date().toISOString();
  const { data: claimed, error: claimError } = await supabase
    .from("dtm_upload_batches")
    .update({ render_dispatched_at: now, status: "rendering", updated_at: now })
    .eq("batch_id", batchId)
    .is("render_dispatched_at", null)
    .select()
    .maybeSingle();
  if (claimError) throw new Error(claimError.message);
  if (!claimed) return null;
  const items: DriveFootageItem[] = files.map((f) => ({
    id: f.id,
    name: f.file_name,
    mime_type: f.mime_type || "video/mp4",
    kind: "video",
    size_bytes: f.size_bytes ?? 0,
  }));
  const res = await dispatchToEngine({
    style: "numbered_archive",
    style_name: template,
    mode: "plan",
    photo_urls: [],
    video_urls: [],
    batch_id: batchId,
    drive_items_b64: encodeDriveItemsB64(items),
    auto_render: true, variations: 1,
    notes: await moodboardNotes(template),
  });
  if (!res.ok) {
    // Release the claim so the batch can be retried instead of stuck in 'rendering'.
    await supabase
      .from("dtm_upload_batches")
      .update({
        render_dispatched_at: null,
        status: "indexing",
        error: `Render dispatch failed (HTTP ${res.status}).`,
        updated_at: new Date().toISOString(),
      })
      .eq("batch_id", batchId);
    throw new Error(`Render dispatch failed (HTTP ${res.status}).`);
  }
  
  void recordRenderBatch({ batch_id: batchId, source: "upload", template, file_ids: files.map((f) => f.id) });
  return { runId: res.runId ?? null };
}

// Ready check for a render, mirroring ArchiveDriveCreate.checkPreviews: finished
// renders are public objects archive-previews/<batch>/<slug>.mp4 in the
// dtm-socialmedia-video-public bucket. HEAD requests find them without downloading
// the video. Returns the first ready slug, or null when nothing is ready yet.
export async function findRenderPreview(batchId: string, slugs: string[]): Promise<string | null> {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!base) return null;
  const found: string[] = [];
  await Promise.all(
    slugs.map(async (slug) => {
      try {
        const res = await fetch(
          `${base}/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/${batchId}/${slug}.mp4`,
          { method: "HEAD" }
        );
        if (res.ok) found.push(slug);
      } catch {
        // Not ready yet.
      }
    })
  );
  return found[0] ?? null;
}

export function renderPreviewUrl(batchId: string, slug: string): string | null {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!base) return null;
  return `${base}/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/${batchId}/${slug}.mp4`;
}
