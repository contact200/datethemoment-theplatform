import { useEffect, useRef, useState } from "react";
import { supabase } from "./lib/supabase";
import { dispatchRejectionFix } from "./lib/renderAgain";

// Approve / Reject. Reject = one step: reason chips + optional note, tap
// "Reject & fix it". Same video kept entirely — only the flagged thing
// changes (cached segments reused), bad clip blocked from future use,
// fixed version appears here linked to the original.
type Verdict = "approved" | "rejected";
const CHIPS = ["Bad clip", "Wrong vibe", "Too slow", "Captions", "Other"];
const POSITIONS = ["first", "second", "third", "last", "all"];

export default function ReelFeedback({ batch, template }: { batch: string; template: string }) {
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [note, setNote] = useState("");
  const [chips, setChips] = useState<string[]>([]);
  const [position, setPosition] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [fixStatus, setFixStatus] = useState<string | null>(null);
  const [fixSummary, setFixSummary] = useState<string | null>(null);
  const [fixBatch, setFixBatch] = useState<string | null>(null);
  const [fixUrl, setFixUrl] = useState<string | null>(null);
  const poll = useRef<number | null>(null);

  useEffect(() => {
    let live = true;
    supabase!.from("reel_feedback").select("rating,feedback,reason_chips,clip_position,fix_status,fix_summary,fix_batch_id").eq("batch_id", batch).eq("template", template).maybeSingle().then(({ data }) => {
      if (!live || !data) return;
      setVerdict(data.rating === "good" ? "approved" : data.rating === "bad" ? "rejected" : null);
      setNote(data.feedback || ""); setChips(data.reason_chips || []); setPosition(data.clip_position || "");
      setFixStatus(data.fix_status || null); setFixSummary(data.fix_summary || null); setFixBatch(data.fix_batch_id || null);
    });
    return () => { live = false; };
  }, [batch, template]);

  useEffect(() => {
    if (!fixBatch || fixUrl) return;
    let live = true;
    const check = async () => {
      const path = `archive-previews/${fixBatch}/${template}.mp4`;
      const { data } = await supabase!.storage.from("dtm-socialmedia-video-public").list(`archive-previews/${fixBatch}`);
      if (live && data?.some((f) => f.name === `${template}.mp4`)) setFixUrl(supabase!.storage.from("dtm-socialmedia-video-public").getPublicUrl(path).data.publicUrl);
      const { data: fb } = await supabase!.from("reel_feedback").select("fix_status,fix_summary").eq("batch_id", batch).eq("template", template).maybeSingle();
      if (live && fb) { setFixStatus(fb.fix_status); setFixSummary(fb.fix_summary); }
    };
    check();
    poll.current = window.setInterval(check, 5000);
    return () => { live = false; if (poll.current) window.clearInterval(poll.current); 
                 }},[fixBatch, fixUrl, batch, template])
  async function save(rating: "good" | "bad") {
    const { data } = await supabase!.auth.getUser();
    if (!data.user) throw new Error("Sign in again.");
    const { error } = await supabase!.from("reel_feedback").upsert({ user_id: data.user.id, batch_id: batch, template, rating, feedback: note.trim() || null, video_path: `${batch}/${template}.mp4`, reason_chips: chips, clip_position: position || null }, { onConflict: "user_id,batch_id,template" });
    if (error) throw error;  }
  
  async function approve() { setBusy(true); setMsg(null); try { await save("good"); setVerdict("approved"); setMsg("Approved — these clips stay in the loop."); } catch { setMsg("Could not save. Try again."); } setBusy(false); }
  async function rejectAndFix() {
    if (!chips.length && !note.trim()) { setMsg("Pick a reason or add a note first."); return; }
    setBusy(true); setMsg(null);
    try {
      await save("bad"); setVerdict("rejected"); setFixStatus("fixing");
      const r = await dispatchRejectionFix({ sourceBatchId: batch, feedback: note.trim(), template, chips, clipPosition: position });
      if (!r.ok) { setFixStatus("failed"); setMsg(r.error || "Could not start the fix."); }
      else { setFixBatch(r.batchId || null); if (r.fixSummary) setFixSummary(r.fixSummary); setMsg(r.alreadyFixing ? "Already fixing this one." : "Fixing… keeping the rest of the video exactly the same."); }
    } catch { setMsg("Could not save. Try again."); }
    setBusy(false);
  }
    const toggle = (c: string) => setChips((s) => s.includes(c) ? s.filter((x) => x !== c) : [...s, c]);
  const chipStyle = (on: boolean): React.CSSProperties => ({ padding: "6px 10px", borderRadius: 999, border: "1px solid #555", background: on ? "#fff" : "transparent", color: on ? "#000" : "inherit", cursor: "pointer", fontSize: 13 });
  return (
    <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button disabled={busy} onClick={approve} style={chipStyle(verdict === "approved")}>✓ Approve</button>
        <span style={{ alignSelf: "center", fontSize: 13, opacity: 0.8 }}>or reject:</span>
        {CHIPS.map((c) => <button key={c} disabled={busy} onClick={() => toggle(c)} style={chipStyle(chips.includes(c))}>{c}</button>)}
      </div>
      {chips.includes("Bad clip") && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}><span>Which clip?</span>{POSITIONS.map((p) => <button key={p} onClick={() => setPosition(position === p ? "" : p)} style={chipStyle(position === p)}>{p}</button>)}</div>}
      <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note — e.g. first clip delete, everything else is perfect" rows={2} style={{ width: "100%", borderRadius: 8, padding: 8, background: "transparent", color: "inherit", border: "1px solid #555" }} />
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button disabled={busy || fixStatus === "fixing"} onClick={rejectAndFix} style={{ padding: "8px 14px", borderRadius: 999, border: "none", background: "#e5484d", color: "#fff", cursor: "pointer", fontWeight: 600 }}>{fixStatus === "fixing" && !fixUrl ? "Fixing…" : "Reject & fix it"}</button>
        {verdict && <span style={{ fontSize: 13, opacity: 0.85 }}>{verdict === "approved" ? "Approved" : "Rejected"}</span>}
      </div>
      {fixStatus === "fixing" && !fixUrl && <div style={{ fontSize: 13 }}>Fixing… same video, only your change. Bad clip blocked from future use.</div>}
      {fixUrl && <div style={{ display: "grid", gap: 6 }}><div style={{ fontSize: 13 }}>✓ Fixed{fixSummary ? `: ${fixSummary}` : ""}</div><video src={fixUrl} controls playsInline style={{ width: "100%", maxWidth: 320, borderRadius: 12 }} />{fixBatch && <ReelFeedback batch={fixBatch} template={template} />}</div>}
      {fixStatus === "failed" && <div style={{ fontSize: 13 }}>Fix did not start — tap Reject & fix it again.</div>}
      {msg && <div style={{ fontSize: 13 }}>{msg}</div>}
      <BlockedClips />
    </div>
  );
}

function BlockedClips() {
  const [rows, setRows] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (open) supabase!.from("blocked_sections").select("id,section_id,file_name,reason,created_at").order("created_at", { ascending: false }).limit(50).then(({ data }) => setRows(data || [])); }, [open]);
  async function unblock(id: string) { await supabase!.from("blocked_sections").delete().eq("id", id); setRows((r) => r.filter((x) => x.id !== id)); }
  return <div style={{ fontSize: 13 }}><button onClick={() => setOpen(!open)} style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0, textDecoration: "underline" }}>{open ? "Hide blocked clips" : "Blocked clips"}</button>{open && (rows.length === 0 ? <div style={{ opacity: 0.8 }}>No blocked clips. Rejected clips land here and stay out of future videos.</div> : rows.map((r) => <div key={r.id} style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}><span>{r.file_name || r.section_id}{r.reason ? ` — ${r.reason}` : ""}</span><button onClick={() => unblock(r.id)} style={{ borderRadius: 999, border: "1px solid #555", background: "transparent", color: "inherit", cursor: "pointer", padding: "2px 8px" }}>Unblock</button></div>))}</div>;
}
