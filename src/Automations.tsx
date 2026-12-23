import { useCallback, useEffect, useState } from "react";
import { ensureIndexed, failedNotice, indexedSet } from "./lib/autoIndex";
import { supabase } from "./lib/supabase";
import { openDrivePicker } from "./lib/drivePicker";
import { encodeDriveItemsB64, type DriveFootageItem } from "./lib/driveFootage";

import { PREVIEW_SLUGS, TEMPLATES, listPreviewSlugs } from "./ArchiveDriveCreate";
import ReelFeedback from "./ReelFeedback";

type Automation = { id: string; enabled: boolean; template: string; cadence_hours: number; cadence_minutes?: number | null; next_run_at?: string | null; footage: DriveFootageItem[]; last_run_at: string | null; last_batch_id: string | null };
type Run = { id: string; batch_id: string; template: string; status: string; source: string; created_at: string; detail: string | null };
const PREVIEW_BASE = import.meta.env.VITE_SUPABASE_URL + "/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/";
export default function Automations() {
  const [auto, setAuto] = useState<Automation | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [ready, setReady] = useState<Record<string, string[]>>({});
  const [unindexed, setUnindexed] = useState<string[]>([]);
  const [status, setStatus] = useState("Loading...");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customVal, setCustomVal] = useState("30");
  const [libraryStyles, setLibraryStyles] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => { void (async () => { try { const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } }; const r = await fetch("/.netlify/functions/style-library", { headers: { Authorization: "Bearer " + (data.session?.access_token ?? "") } }); const d = await r.json(); if (r.ok && Array.isArray(d.styles)) { const slug = (v?: string) => String(v ?? "").trim().toLowerCase().replace(/^reverse_engineer:/, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); const seen = new Set(TEMPLATES.flatMap(([v, l]) => [slug(v), slug(l)])); setLibraryStyles(d.styles.flatMap((s: { id?: string; name?: string }) => { if (!s.id) return []; const id = String(s.id).replace(/^reverse_engineer:/i, ""); const name = String(s.name ?? id).replace(/^reverse_engineer:/i, ""); const keys = [slug(id), slug(name)]; if (keys.some((k) => seen.has(k))) return []; keys.forEach((k) => seen.add(k)); return [{ id, name }]; })); } } catch { /* numbered-archive templates still work */ } })(); }, []);

  const loadRuns = useCallback(async () => {
    const { data } = await supabase!.from("reel_automation_runs").select("id,batch_id,template,status,source,created_at,detail").order("created_at", { ascending: false }).limit(12);
    if (data) setRuns(data as Run[]);
  }, []);
  useEffect(() => {
    (async () => {
      const { data, error } = await supabase!.from("reel_automations").select("id,enabled,template,cadence_hours,cadence_minutes,next_run_at,footage,last_run_at,last_batch_id").maybeSingle();
      if (error) { setStatus("Automations unavailable: " + error.message); return; }
      if (data) { setAuto(data as Automation); setStatus(""); }
      else {
        const ins = await supabase!.from("reel_automations").insert({}).select("id,enabled,template,cadence_hours,cadence_minutes,next_run_at,footage,last_run_at,last_batch_id").single();
        if (ins.error) { setStatus("Automations unavailable: " + ins.error.message); return; }
        setAuto(ins.data as Automation); setStatus("");
      }
      loadRuns();
    })();
  }, [loadRuns]);
  async function deleteGeneration(run: Run) {
    setConfirming(null);
    setDeleting(run.id); setStatus("");
    try {
      const folder = "archive-previews/" + run.batch_id;
      const bucket = supabase!.storage.from("dtm-socialmedia-video-public");
      const listed = await bucket.list(folder, { limit: 100 });
      if (listed.error) throw listed.error;
      const paths = (listed.data ?? []).filter((f) => f.id).map((f) => folder + "/" + f.name);
      if (paths.length) {
        const removed = await bucket.remove(paths);
        if (removed.error) throw removed.error;
      }
      const { data, error } = await supabase!.from("reel_automation_runs").delete().eq("id", run.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Generation was not deleted.");
      setRuns((prev) => prev.filter((r) => r.id !== run.id));
      setReady((prev) => { const next = { ...prev }; delete next[run.batch_id]; return next; });
    } catch (e) {
      setStatus("Delete failed: " + ((e as { message?: string })?.message ?? String(e)));
    } finally { setDeleting(null); }
  }
  const cadenceMins = auto ? (auto.cadence_minutes ?? auto.cadence_hours * 60) : 1440;
  function saveCadence(mins: number) { const m = Math.min(10080, Math.max(5, Math.round(mins) || 60)); setCustomOpen(false); void save({ cadence_minutes: m, cadence_hours: Math.max(1, Math.ceil(m / 60)), next_run_at: new Date(Date.now() + m * 60000).toISOString() }, m === 60 ? "Hourly. Next run in about an hour." : "Timer set. Next run in about " + m + " minutes."); }
  async function save(patch: Partial<Automation>, message = "Saved.") {
    if (!auto) return;
    const next = { ...auto, ...patch }; setAuto(next); setBusy(true);
    const { error } = await supabase!.from("reel_automations").update({ enabled: next.enabled, template: next.template, cadence_hours: next.cadence_hours, cadence_minutes: next.cadence_minutes ?? next.cadence_hours * 60, next_run_at: next.next_run_at ?? null, footage: next.footage, updated_at: new Date().toISOString() }).eq("id", auto.id);
    setBusy(false); setStatus(error ? "Could not save: " + error.message : message);
    if (error) setAuto(auto);
  }
  async function checkIndexed(items: DriveFootageItem[]) {
    if (!items.length) { setUnindexed([]); return; }
    const indexed = await indexedSet(items.map((f) => f.id));
    setUnindexed(items.filter((f) => !indexed.has(f.id)).map((f) => f.name));
  }
  useEffect(() => { if (auto) checkIndexed(auto.footage); }, [auto?.id, auto?.footage]);
  async function choose(add: boolean) {
    if (!auto) return;
    try {
      const picked = await openDrivePicker(200);
      if (!picked || !picked.length) return;
      const merged = add ? [...auto.footage, ...picked.filter((f) => !auto.footage.some((x) => x.id === f.id))] : picked;
      await save({ footage: merged }, merged.length + " footage file(s) saved to your automation pool.");
      // Index new pool files right away in the background: scheduled
      // generations can only pick from indexed files, so files added here
      // used to sit unusable (and invisible to the shuffle) until Run now.
      void ensureIndexed(merged, () => {})
        .then((r) => { void checkIndexed(merged); if (r.failed.length) setStatus(failedNotice(r.failed)); })
        .catch(() => {});
    } catch (e) { setStatus(e instanceof Error ? e.message : "Google Drive picker failed."); }
  }
  async function fireAutomation(payload: Record<string, unknown>) { const { data: sess } = (await supabase?.auth.getSession()) ?? { data: { session: null } }; const r = await fetch("/.netlify/functions/automation-fire", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (sess.session?.access_token ?? "") }, body: JSON.stringify(payload) }); return { ok: r.ok, status: r.status, error: r.ok ? "" : (await r.text()).slice(0, 200) }; }
  async function startAutomation() { await save({ enabled: true, next_run_at: new Date(Date.now() + cadenceMins * 60000).toISOString() }, "Automation started. Firing the first render now; the timer is already running, so a failed render can never stall it."); await runNow(); }
  async function runNow() {
    if (!auto || !auto.footage.length || busy) return;
      setBusy(true); setStatus("Checking indexing…");
      const ensured = await ensureIndexed(auto.footage, setStatus);
      if (!ensured.indexed.length) { setStatus(failedNotice(ensured.failed) || "Nothing could be indexed."); setBusy(false); return; }
      const okIds = new Set(ensured.indexed.map((f) => f.id));
      const okFootage = auto.footage.filter((f: any) => okIds.has(f.id));
      setStatus((ensured.failed.length ? failedNotice(ensured.failed) + " " : "") + "Sending one generation from your saved pool...");
    const batch = "autorun-" + auto.id + "-" + Date.now();
    try {
      const res = await fireAutomation({ kind: "numbered_archive", style: "numbered_archive", style_name: (() => { const list = auto.template.split(",").map((x) => x.trim()).filter(Boolean); const last = runs.find((r) => list.includes(r.template))?.template; return list.length > 1 && last ? list[(list.indexOf(last) + 1) % list.length] : (list[0] || "auto"); })(), mode: "plan", photo_urls: [], video_urls: [], batch_id: batch, automation_id: auto.id, cadence_minutes: cadenceMins, source: "manual", drive_items_b64: encodeDriveItemsB64(okFootage), auto_render: true, variations: 1 });
      if (!res.ok) throw new Error("Run failed (" + res.status + ")" + (res.error ? ": " + res.error : "") + ". Nothing was rendered.");
      setStatus((ensured.failed.length ? failedNotice(ensured.failed) + " " : "") + "Generation sent. It shuffles unused footage first; the preview appears below when it finishes, with Telegram review. Nothing is posted.");
      setTimeout(loadRuns, 15000);
    } catch (e) { setStatus(e instanceof Error ? e.message : "Run failed."); }
    setBusy(false);
  }
  useEffect(() => {
    if (!runs.some((r) => r.status === "running")) return;
    const t = setInterval(loadRuns, 20000); return () => clearInterval(t);
  }, [runs, loadRuns]);
  useEffect(() => {
    let live = true;
    (async () => {
      const next: Record<string, string[]> = {};
      for (const run of runs) {
        const slugs = [...new Set([...PREVIEW_SLUGS, "hype", "auto", run.template.split(":")[0].toLowerCase()])];
        const found: string[] = await listPreviewSlugs(run.batch_id);
        for (const slug of slugs) { try { const r = await fetch(PREVIEW_BASE + run.batch_id + "/" + slug + ".mp4", { method: "HEAD" }); if (r.ok && !found.includes(slug)) found.push(slug); } catch { /* still rendering */ } }
        next[run.batch_id] = found;
      }
      if (live) setReady(next);
    })();
    return () => { live = false; };
  }, [runs]);
  if (!auto) return <div style={{ padding: 24 }}><h2>Automations</h2><p role="status">{status}</p></div>;
  const canRun = auto.footage.length > 0 && !busy;
  return (
    <div style={{ padding: 24, maxWidth: 1100 }}>
      <h2>Automations</h2>
      <p>Choose a pool of footage once. Each generation auto-shuffles with a fresh seed, unused and least-used indexed sections first, so you get something new each time. Previews land here with feedback, plus Telegram review. Nothing is posted, and nothing runs until you press Start or Run now.</p>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", margin: "18px 0" }}>
        <button type="button" className="btn" onClick={() => choose(false)} disabled={busy} style={{ background: "#15803d", color: "#ffffff", border: "2px solid #14532d", borderRadius: 10, padding: "10px 18px", minHeight: 44, fontWeight: 800, cursor: busy ? "wait" : "pointer", opacity: busy ? 0.75 : 1 }}>Choose footage</button>
        <button type="button" className="btn" onClick={() => choose(true)} disabled={busy || !auto.footage.length} style={{ background: "#dcfce7", color: "#14532d", border: "2px solid #16a34a", borderRadius: 10, padding: "10px 18px", minHeight: 44, fontWeight: 700, cursor: busy || !auto.footage.length ? "not-allowed" : "pointer", opacity: busy || !auto.footage.length ? 0.8 : 1 }}>Add more footage</button>
        <button type="button" className="btn" onClick={() => save({ footage: [], enabled: false }, "Footage pool cleared and automation paused.")} disabled={busy || !auto.footage.length} style={{ background: "#f0fdf4", color: "#166534", border: "2px solid #15803d", borderRadius: 10, padding: "10px 18px", minHeight: 44, fontWeight: 700, cursor: busy || !auto.footage.length ? "not-allowed" : "pointer", opacity: busy || !auto.footage.length ? 0.8 : 1 }}>Clear footage</button>
        <span style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "8px 14px", borderRadius: 999, background: "#dcfce7", color: "#14532d", border: "2px solid #16a34a", fontWeight: 800 }}>{auto.footage.length} file(s) in pool{unindexed.length ? ", " + unindexed.length + " not indexed yet (will be indexed automatically on Run)" : ""}</span>
      </div>
      {auto.footage.length > 0 && <details style={{ margin: "4px 0 8px" }}><summary style={{ cursor: "pointer", width: "fit-content", maxWidth: "100%", padding: "8px 14px", border: "1px solid rgba(22,163,74,.55)", borderRadius: 999, background: "rgba(22,163,74,.12)", fontWeight: 700 }} aria-label="Show or hide chosen files">{auto.footage.length} file{auto.footage.length === 1 ? "" : "s"} chosen — tap to show</summary><ul style={{ maxHeight: 320, overflow: "auto", margin: "8px 0", paddingRight: 4 }}>{auto.footage.map((f) => <li key={f.id}>{f.name}{unindexed.includes(f.name) ? " (not indexed)" : ""}</li>)}</ul></details>}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", margin: "18px 0" }}>
        <fieldset aria-label="Automation templates" style={{ border: "1px solid rgba(22,163,74,.55)", borderRadius: 12, padding: "10px 14px" }}><legend style={{ fontWeight: 800, padding: "0 6px" }}>Templates (pick one or more — they alternate each run)</legend><div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{[...TEMPLATES.map(([value, label]) => [value, label] as const), ...libraryStyles.map((s) => [s.id, s.name + " (Reverse-engineered)"] as const)].map(([value, label]) => { const selected = auto.template.split(",").map((x) => x.trim()).filter(Boolean); const on = selected.includes(value); return <label key={value} style={{ display: "inline-flex", gap: 6, alignItems: "center", padding: "8px 12px", borderRadius: 999, border: "2px solid " + (on ? "#15803d" : "#d1d5db"), background: on ? "#dcfce7" : "transparent", fontWeight: 700, cursor: "pointer" }}><input type="checkbox" checked={on} disabled={busy} onChange={() => { const next = on ? selected.filter((x) => x !== value) : [...selected, value]; if (next.length) void save({ template: next.join(",") }, next.length > 1 ? "Templates saved — they alternate each run." : "Template saved."); }} />{label}</label>; })}</div></fieldset>
        <label>Cadence <select aria-label="Automation cadence" value={customOpen || ![60, 1440, 2880, 10080].includes(cadenceMins) ? "custom" : cadenceMins} onChange={(e) => { if (e.target.value === "custom") { setCustomVal(String([60, 1440, 2880, 10080].includes(cadenceMins) ? 30 : cadenceMins)); setCustomOpen(true); } else saveCadence(Number(e.target.value)); }} className="btn"><option value={60}>Hourly</option><option value={1440}>Daily</option><option value={2880}>Every 2 days</option><option value={10080}>Weekly</option><option value="custom">Every N minutes…</option></select></label>{(customOpen || ![60, 1440, 2880, 10080].includes(cadenceMins)) && <span> Every <input aria-label="Minutes between generations" type="number" min={5} max={1440} step={5} value={customOpen ? customVal : cadenceMins} onChange={(e) => { setCustomOpen(true); setCustomVal(e.target.value); }} style={{ width: 72 }} /> minutes <button type="button" className="btn" disabled={busy} onClick={() => saveCadence(Math.min(1440, Math.max(5, Number(customOpen ? customVal : cadenceMins) || 30)))}>Set timer</button></span>}
        {auto.enabled
          ? <button type="button" className="btn" onClick={() => save({ enabled: false }, "Automation paused. Scheduled generations stop until you press Start.")} disabled={busy}>Pause</button>
          : <button type="button" className="btn" disabled={busy} onClick={() => void startAutomation()}>Start automation</button>}
        <button type="button" className="btn" onClick={runNow} disabled={!canRun}>Run now</button>
        <span>{auto.enabled ? (auto.next_run_at ? "Running on your cadence." : "First render running.") + (auto.next_run_at ? " Next run " + new Date(auto.next_run_at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + "." : "") : "Paused."}{auto.last_run_at ? " Last generation " + new Date(auto.last_run_at).toLocaleString() + "." : ""}</span>
      </div>
      {status && <p role="status">{status}</p>}
      <h3>Generations</h3>
      {!runs.length && <p>No generations yet. Choose footage, then Start or Run now.</p>}
      {runs.map((run) => (
        <div key={run.id} style={{ borderTop: "1px solid rgba(127,127,127,.35)", padding: "16px 0" }}>
          <p style={{ margin: "0 0 10px" }}><strong>{(TEMPLATES.find(([v]) => v === run.template) || [run.template, run.template])[1]}</strong> · {new Date(run.created_at).toLocaleString()} · {run.source} · {run.status}{run.detail ? " · " + run.detail : ""}</p>
          {confirming === run.id ? (<span style={{ display: "inline-flex", gap: 8, marginBottom: 10 }}><button type="button" className="btn" onClick={() => deleteGeneration(run)} disabled={deleting === run.id} style={{ background: "#b91c1c", color: "#fff", border: "2px solid #991b1b", borderRadius: 10, padding: "10px 18px", minHeight: 44, fontWeight: 700, cursor: "pointer" }}>{deleting === run.id ? "Deleting..." : "Confirm delete"}</button><button type="button" className="btn" onClick={() => setConfirming(null)} style={{ background: "#fff", color: "#172024", border: "2px solid #64748b", borderRadius: 10, padding: "10px 18px", minHeight: 44, fontWeight: 700, cursor: "pointer" }}>Cancel</button></span>) : (<button type="button" className="btn" onClick={() => setConfirming(run.id)} aria-label="Delete generation" style={{ marginBottom: 10, background: "#fef2f2", color: "#b91c1c", border: "2px solid #dc2626", borderRadius: 10, padding: "10px 18px", minHeight: 44, fontWeight: 700, cursor: "pointer" }}>Delete</button>)}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 16 }}>
            {(run.template === "all_versions" ? PREVIEW_SLUGS : [run.template]).map((slug) => {
              const url = PREVIEW_BASE + run.batch_id + "/" + slug + ".mp4";
              const isReady = (ready[run.batch_id] || []).includes(slug);
              return (
                <div key={slug}>
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>{(TEMPLATES.find(([v]) => v === slug) || [slug, slug])[1]}</div>
                  {isReady ? <><video src={url} controls playsInline preload="metadata" style={{ width: "100%", aspectRatio: "16/9", background: "#000", borderRadius: 12 }} /><div><a href={url} target="_blank" rel="noreferrer">Open / download</a></div><ReelFeedback batch={run.batch_id} template={slug} /></> : <p>{run.status === "running" ? "Rendering..." : "Preview not available."}</p>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
