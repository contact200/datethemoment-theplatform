import { supabase as supabaseClient } from "./supabase";

// Nullable in type only; narrow it once here.
const supabase = supabaseClient!;

export type RenderBatchSource = "drive" | "upload";

export interface RenderBatch {
  batch_id: string;
  user_id: string;
  source: RenderBatchSource;
  template: string;
  file_ids: string[];
  feedback: string | null;
  parent_batch_id: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

// Record a dispatched render batch so a rejected preview can be re-rendered
// later with the same files and template. A registry failure must not break
// the render flow, so errors are logged and swallowed here.
export async function recordRenderBatch(input: {
  batch_id: string;
  source: RenderBatchSource;
  template: string;
  file_ids: string[];
}): Promise<void> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData?.session?.user?.id;
    if (!userId) return;
    const { error } = await supabase.from("dtm_render_batches").upsert(
      {
        batch_id: input.batch_id,
        user_id: userId,
        source: input.source,
        template: input.template,
        file_ids: input.file_ids,
        status: "rendering",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "batch_id" },
    );
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error("recordRenderBatch failed", e);
  }
}

export async function fetchRenderBatch(batchId: string): Promise<RenderBatch | null> {
  const { data, error } = await supabase
    .from("dtm_render_batches")
    .select("*")
    .eq("batch_id", batchId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as RenderBatch | null) ?? null;
}

// Dispatch a new render of the same files/template with the given feedback.
// The server-side function records the new batch row and dispatches the
// numbered-archive workflow with the feedback as its notes input.
export async function renderAgain(
  sourceBatchId: string,
  feedback: string,
): Promise<{ batch_id: string }> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error("Sign in again to render again.");
  const res = await fetch("/.netlify/functions/render-again-dispatch", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ source_batch_id: sourceBatchId, feedback }),
  });
  const body = (await res.json().catch(() => ({}))) as { batch_id?: string; error?: string };
  if (!res.ok || !body.batch_id) {
    throw new Error(body?.error || `Render again failed (HTTP ${res.status}).`);
  }
  return { batch_id: body.batch_id };
}

export async function dispatchRejectionFix(input: { sourceBatchId: string; feedback: string; template: string; chips: string[]; clipPosition?: string }): Promise<{ ok: boolean; batchId?: string; alreadyFixing?: boolean; fixSummary?: string | null; error?: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, error: "Sign in again to fix this." };
  const res = await fetch("/.netlify/functions/render-again-dispatch", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ source_batch_id: input.sourceBatchId, feedback: input.feedback, template: input.template, chips: input.chips, clip_position: input.clipPosition || "" }) });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok) return { ok: false, error: "Could not start the fix. Try again." };
  return { ok: true, batchId: body.batch_id, alreadyFixing: !!body.already_fixing, fixSummary: body.fix_summary || null };
}
