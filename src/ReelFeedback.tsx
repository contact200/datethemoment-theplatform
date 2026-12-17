import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";

// Per-video feedback, persisted in Supabase reel_feedback (own rows only).
export default function ReelFeedback({ batch, template }: { batch: string; template: string }) {
  const videoPath = "archive-previews/" + batch + "/" + template + ".mp4";
  const [rating, setRating] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    supabase!.from("reel_feedback").select("rating,feedback,updated_at").eq("batch_id", batch).eq("template", template).maybeSingle()
      .then(({ data, error }) => {
        if (!live) return;
        if (error) { setStatus("Feedback unavailable: " + error.message); return; }
        if (data) { setRating(data.rating); setText(data.feedback || ""); setStatus("Saved " + new Date(data.updated_at).toLocaleString()); }
      });
    return () => { live = false; };
  }, [batch, template]);
  async function save() {
    setBusy(true); setStatus("Saving...");
    const { data: auth } = await supabase!.auth.getUser();
    if (!auth.user) { setStatus("Sign in to save feedback."); setBusy(false); return; }
    const { error } = await supabase!.from("reel_feedback").upsert(
      { user_id: auth.user.id, batch_id: batch, template, video_path: videoPath, rating, feedback: text.trim(), updated_at: new Date().toISOString() },
      { onConflict: "user_id,batch_id,template" });
    setBusy(false);
    setStatus(error ? "Could not save: " + error.message : "Saved " + new Date().toLocaleString());
  }
  const btn = (value: string, label: string) => (
    <button type="button" aria-pressed={rating === value} onClick={() => setRating(rating === value ? null : value)}
      style={{ padding: "6px 14px", borderRadius: 999, cursor: "pointer", border: "1px solid rgba(127,127,127,.5)", background: rating === value ? "#14532d" : "transparent", color: rating === value ? "#fff" : "inherit", fontWeight: 700 }}>{label}</button>
  );
  return (
    <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8 }}>{btn("good", "Good")}{btn("bad", "Bad")}</div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Feedback on this video..."
        style={{ width: "100%", boxSizing: "border-box", borderRadius: 10, padding: 10, font: "inherit" }} />
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className="btn" onClick={save} disabled={busy}>{busy ? "Saving..." : "Save feedback"}</button>
        {status && <span style={{ fontSize: 13, opacity: 0.8 }}>{status}</span>}
      </div>
    </div>
  );
}
