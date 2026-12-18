import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";
import { findRenderPreview, renderPreviewUrl } from "./lib/uploadLane";
import { renderAgain } from "./lib/renderAgain";

// Approve / Reject for a rendered preview, persisted in Supabase reel_feedback
// (own rows only). The rating column only accepts 'good' / 'bad', so Approve is
// stored as good and Reject as bad. A rejection carries short feedback, and a
// "Render again" action re-renders the same files/template with that feedback
// as the render's direction.
type Verdict = "approved" | "rejected";
const toStored = (v: Verdict) => (v === "approved" ? "good" : "bad");
const fromStored = (r: string | null): Verdict | null =>
  r === "good" ? "approved" : r === "bad" ? "rejected" : null;

export default function ReelFeedback({ batch, template }: { batch: string; template: string }) {
  const videoPath = "archive-previews/" + batch + "/" + template + ".mp4";
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [feedback, setFeedback] = useState("");
  const [showFeedback, setShowFeedback] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [newBatch, setNewBatch] = useState<string | null>(null);
  const [newReady, setNewReady] = useState(false);
  const [newStatus, setNewStatus] = useState("");

  useEffect(() => {
    let live = true;
    supabase!.from("reel_feedback").select("rating,feedback,updated_at").eq("batch_id", batch).eq("template", template).maybeSingle()
      .then(({ data, error }) => {
        if (!live) return;
        if (error) { setStatus("Feedback unavailable: " + error.message); return; }
        if (data) {
          const v = fromStored(data.rating as string | null);
          setVerdict(v);
          setFeedback((data.feedback as string) || "");
          if (v === "rejected") setShowFeedback(true);
          setStatus("Saved " + new Date(data.updated_at as string).toLocaleString());
        }
      });
    return () => { live = false; };
  }, [batch, template]);

  // Poll for the re-rendered preview once a render-again batch exists.
  useEffect(() => {
    if (!newBatch) return;
    let live = true;
    const tick = async () => {
      const found = await findRenderPreview(newBatch, [template]);
      if (!live) return;
      if (found?.includes(template)) {
        setNewReady(true);
        setNewStatus("Re-rendered preview is ready.");
      }
    };
    void tick();
    const id = window.setInterval(tick, 10000);
    return () => { live = false; window.clearInterval(id); };
  }, [newBatch, template]);

  async function save(v: Verdict, text: string) {
    setBusy(true);
    setStatus("Saving...");
    const { data: auth } = await supabase!.auth.getUser();
    if (!auth.user) { setStatus("Sign in to save feedback."); setBusy(false); return; }
    const { error } = await supabase!.from("reel_feedback").upsert(
      { user_id: auth.user.id, batch_id: batch, template, video_path: videoPath, rating: toStored(v), feedback: text.trim(), updated_at: new Date().toISOString() },
      { onConflict: "user_id,batch_id,template" },
    );
    setBusy(false);
    if (error) { setStatus("Could not save: " + error.message); return; }
    setVerdict(v);
    setFeedback(text);
    if (v === "rejected") setShowFeedback(true);
    setStatus(v === "approved" ? "Approved." : "Rejected. Feedback saved.");
  }

  async function onRenderAgain() {
    if (!feedback.trim()) { setStatus("Add feedback first, then render again."); return; }
    setBusy(true);
    setNewStatus("Re-rendering with your feedback...");
    setStatus("");
    try {
      const { batch_id } = await renderAgain(batch, feedback.trim());
      setNewBatch(batch_id);
      setNewReady(false);
    } catch (e) {
      setNewStatus(e instanceof Error ? e.message : "Render again failed.");
    } finally {
      setBusy(false);
    }
  }

  const approved = verdict === "approved";
  const rejected = verdict === "rejected";

  return (
    <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          disabled={busy}
          onClick={() => void save("approved", feedback)}
          style={{ padding: "6px 14px", borderRadius: 999, cursor: "pointer", border: "1px solid #14532d", background: approved ? "#14532d" : "#fff", color: approved ? "#fff" : "#14532d" }}
        >
          {approved ? "Approved" : "Approve"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setShowFeedback(true)}
          style={{ padding: "6px 14px", borderRadius: 999, cursor: "pointer", border: "1px solid #7f1d1d", background: rejected ? "#7f1d1d" : "#fff", color: rejected ? "#fff" : "#7f1d1d" }}
        >
          {rejected ? "Rejected" : "Reject"}
        </button>
      </div>
      {showFeedback && (
        <div style={{ display: "grid", gap: 6 }}>
          <textarea
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="What was wrong / what should change?"
            rows={2}
            style={{ width: "100%", borderRadius: 8, padding: 8 }}
          />
          <div>
            <button
              type="button"
              disabled={busy || !feedback.trim()}
              onClick={() => void save("rejected", feedback)}
              style={{ padding: "6px 14px", borderRadius: 999, cursor: "pointer", border: "1px solid #14532d", background: "#14532d", color: "#fff" }}
            >
              Save rejection
            </button>
          </div>
        </div>
      )}
      {rejected && feedback.trim() && (
        <div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onRenderAgain()}
            style={{ padding: "6px 14px", borderRadius: 999, cursor: "pointer", border: "1px solid #14532d", background: "#14532d", color: "#fff" }}
          >
            Render again with this feedback
          </button>
        </div>
      )}
      {newBatch && (
        <div style={{ display: "grid", gap: 8 }}>
          <p>{newReady ? "Re-rendered preview is ready." : newStatus || "Re-rendering with your feedback..."}</p>
          {newReady && (
            <>
              <video controls preload="metadata" src={renderPreviewUrl(newBatch, template) ?? undefined} style={{ width: "100%", borderRadius: 12 }} />
              <ReelFeedback batch={newBatch} template={template} />
            </>
          )}
        </div>
      )}
      {status && <p>{status}</p>}
    </div>
  );
}
