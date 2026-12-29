import { useCallback, useEffect, useRef, useState } from "react";
import { ensureIndexed, failedNotice, indexedSet } from "./lib/autoIndex";
import { supabase } from "./lib/supabase";
import { openDrivePicker } from "./lib/drivePicker";
import { encodeDriveItemsB64, type DriveFootageItem } from "./lib/driveFootage";

import { TEMPLATES, WorkingSpinner, listPreviewSlugs } from "./ArchiveDriveCreate";
import ReelFeedback from "./ReelFeedback";
import HoverVideo from "./HoverVideo";
import Stats from "./Stats";
import { clock, countdown, dayWord, every, fullDate } from "./lib/time";
import "./automations.css";

type Automation = { id: string; enabled: boolean; template: string; cadence_hours: number; cadence_minutes?: number | null; next_run_at?: string | null; footage: DriveFootageItem[]; last_run_at: string | null; last_batch_id: string | null };
type Run = { id: string; batch_id: string; template: string; status: string; source: string; created_at: string; detail: string | null };
const PREVIEW_BASE = import.meta.env.VITE_SUPABASE_URL + "/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/";
const splitStyles = (template: string) => [...new Set(template.split(",").map((x) => x.trim().split(":")[0]).filter(Boolean))];
const videoUrl = (batch: string, slug: string) => PREVIEW_BASE + batch + "/" + slug + ".mp4";
// Time only while it matters today; the day appears when it is another day.
const When = ({ at }: { at: string | number }) => <><b>{clock(at)}</b>{dayWord(at) ? " " + dayWord(at) : ""}</>;

export default function Automations() {
  const [auto, setAuto] = useState<Automation | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [ready, setReady] = useState<Record<string, string[]>>({});
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const [inactiveOpen, setInactiveOpen] = useState(false);
  const [gensOpen, setGensOpen] = useState(() => { try { return localStorage.getItem("dtm-generations-open") === "1"; } catch { return false; } });
  const showGens = (open: boolean) => { setGensOpen(open); try { localStorage.setItem("dtm-generations-open", open ? "1" : "0"); } catch { /* not remembered */ } };
  const [now, setNow] = useState(() => Date.now());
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
  function saveCadence(mins: number) { const m = Math.min(10080, Math.max(5, Math.round(mins) || 60)); setCustomOpen(false); void save({ cadence_minutes: m, cadence_hours: Math.max(1, Math.ceil(m / 60)), next_run_at: new Date(Date.now() + m * 60000).toISOString() }, m === 60 ? "Saved." : "Saved."); }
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
  async function startAutomation() { await save({ enabled: true, next_run_at: new Date(Date.now() + cadenceMins * 60000).toISOString() }, "Started."); await runNow(); }
  async function runNow() {
    if (!auto || !auto.footage.length || busy) return;
      setBusy(true); setStatus("Working…");
      const ensured = await ensureIndexed(auto.footage, setStatus);
      if (!ensured.indexed.length) { setStatus(failedNotice(ensured.failed) || "Nothing could be indexed."); setBusy(false); return; }
      const okIds = new Set(ensured.indexed.map((f) => f.id));
      const okFootage = auto.footage.filter((f: any) => okIds.has(f.id));
      setStatus((ensured.failed.length ? failedNotice(ensured.failed) + " " : "") + "Working…");
    const batch = "autorun-" + auto.id + "-" + Date.now();
    try {
      const res = await fireAutomation({ kind: "numbered_archive", style: "numbered_archive", style_name: (() => { const list = auto.template.split(",").map((x) => x.trim()).filter(Boolean); const last = runs.find((r) => list.includes(r.template))?.template; return list.length > 1 && last ? list[(list.indexOf(last) + 1) % list.length] : (list[0] || "auto"); })(), mode: "plan", photo_urls: [], video_urls: [], batch_id: batch, automation_id: auto.id, cadence_minutes: cadenceMins, source: "manual", drive_items_b64: encodeDriveItemsB64(okFootage), auto_render: true, variations: 1 });
      if (!res.ok) throw new Error("Run failed (" + res.status + ")" + (res.error ? ": " + res.error : "") + ". Nothing was rendered.");
      setStatus((ensured.failed.length ? failedNotice(ensured.failed) + " " : "") + "Rendering…");
      setTimeout(loadRuns, 15000);
    } catch (e) { setStatus(e instanceof Error ? e.message : "Run failed."); }
    setBusy(false);
  }
  useEffect(() => {
    if (!runs.some((r) => r.status === "running")) return;
    const t = setInterval(loadRuns, 20000); return () => clearInterval(t);
  }, [runs, loadRuns]);
  // Finished videos per run. A run already found is not looked up again.
  useEffect(() => {
    let live = true;
    void (async () => {
      const open = runs.filter((r) => r.status !== "failed" && !ready[r.batch_id]?.length);
      const found = await Promise.all(open.map(async (r) => [r.batch_id, await listPreviewSlugs(r.batch_id)] as const));
      if (live && found.some(([, slugs]) => slugs.length)) setReady((prev) => ({ ...prev, ...Object.fromEntries(found) }));
    })();
    return () => { live = false; };
  }, [runs, ready]);

  // Clock for the countdown.
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // Keep the schedule true without a page reload. Only the timer fields are refreshed,
  // so nothing you are changing on this page is overwritten.
  const autoId = auto?.id;
  const busyRef = useRef(false);
  useEffect(() => { busyRef.current = busy; }, [busy]);
  useEffect(() => {
    if (!autoId) return;
    const t = setInterval(async () => {
      if (busyRef.current || document.hidden) return;
      const { data } = await supabase!.from("reel_automations").select("next_run_at,last_run_at,last_batch_id").eq("id", autoId).maybeSingle();
      if (data && !busyRef.current) setAuto((prev) => prev ? { ...prev, ...data } : prev);
      void loadRuns();
    }, 30000);
    return () => clearInterval(t);
  }, [autoId, loadRuns]);

  // The latest real video for each style, for its thumbnail.
  const styles = [...TEMPLATES.map(([id, name]) => ({ id: String(id), name: String(name), learned: false })), ...libraryStyles.map((x) => ({ ...x, learned: true }))];
  const nameOf = (id: string) => styles.find((x) => x.id === id)?.name ?? id;
  const activeIds = auto ? splitStyles(auto.template) : [];
  const active = activeIds.map((id) => styles.find((x) => x.id === id) ?? { id, name: id, learned: false });
  const inactive = styles.filter((x) => !activeIds.includes(x.id));
  const wanted = (inactiveOpen ? [...active, ...inactive] : active).map((x) => x.id).join(",");
  const newest = runs.find((r) => r.status !== "failed" && r.status !== "running")?.batch_id ?? "";
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void (async () => {
      const [a, b] = await Promise.all([
        supabase!.from("reel_automation_runs").select("batch_id,template,created_at").neq("status", "failed").order("created_at", { ascending: false }).limit(150),
        supabase!.from("dtm_render_batches").select("batch_id,template,created_at").order("created_at", { ascending: false }).limit(150),
      ]);
      const past = [...(a.data ?? []), ...(b.data ?? [])].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
      const seen = new Map<string, Promise<string[]>>();
      const list = (batch: string) => { if (!seen.has(batch)) seen.set(batch, listPreviewSlugs(batch)); return seen.get(batch)!; };
      await Promise.all(wanted.split(",").map(async (id) => {
        let url: string | null = null;
        for (const row of past.filter((r) => { const t = splitStyles(String(r.template)); return t.includes(id) || t.includes("all_versions"); }).slice(0, 4)) {
          const slug = (await list(row.batch_id)).find((x) => x === id || x.startsWith(id + "-v"));
          if (slug) { url = videoUrl(row.batch_id, slug); break; }
        }
        if (live) setThumbs((prev) => prev[id] === url ? prev : { ...prev, [id]: url });
      }));
    })();
    return () => { live = false; };
  }, [wanted, newest]);

  if (!auto) return <div style={{ padding: 24 }}><h2>Automations</h2><WorkingSpinner />{status && status !== "Loading..." && <p role="status">{status}</p>}</div>;
  const canRun = auto.footage.length > 0 && !busy;
  const rendering = runs.filter((r) => r.status === "running" && !(ready[r.batch_id] || []).length);
  const finished = runs.filter((r) => (ready[r.batch_id] || []).length);
  const failed = runs.filter((r) => r.status === "failed" && !(ready[r.batch_id] || []).length);
  const noVideo = runs.filter((r) => r.status !== "running" && r.status !== "failed" && !(ready[r.batch_id] || []).length);
  const untilNext = auto.next_run_at ? new Date(auto.next_run_at).getTime() - now : null;
  const lastRun = runs.find((r) => !rendering.includes(r));
  const videoCount = finished.reduce((n, r) => n + ready[r.batch_id].length, 0);
  const toggle = (id: string, on: boolean) => { const next = on ? [...activeIds, id] : activeIds.filter((x) => x !== id); if (next.length) void save({ template: next.join(",") }, nameOf(id) + (on ? " is on." : " is off.")); };
  const presets = [60, 1440, 2880, 10080];
  const custom = customOpen || !presets.includes(cadenceMins);
  const deleteButtons = (run: Run) => confirming === run.id
    ? <><button type="button" className="btn is-danger" onClick={() => deleteGeneration(run)} disabled={deleting === run.id}>{deleting === run.id ? "Deleting…" : (ready[run.batch_id] || []).length > 1 ? `Delete all ${ready[run.batch_id].length} from this run` : "Confirm delete"}</button><button type="button" className="btn is-quiet" onClick={() => setConfirming(null)}>Cancel</button></>
    : <button type="button" className="btn is-danger" onClick={() => setConfirming(run.id)} aria-label={"Delete " + splitStyles(run.template).map(nameOf).join(" and ")}>Delete</button>;

  return (
    <div className="auto">
      <div className="auto-head">
        <h2>Automations</h2>
        <span className={auto.enabled ? "auto-pill is-on" : "auto-pill"}>{auto.enabled ? "Running on a timer" : "Paused"}</span>
        {rendering.length > 0 && <span className="auto-pill is-busy">Rendering now</span>}
      </div>

      <Stats compact items={[
        auto.enabled
          ? { label: "Next run", strong: true, value: untilNext === null ? "Not set" : untilNext <= 0 ? "Starting" : countdown(untilNext), note: auto.next_run_at ? <>at <When at={auto.next_run_at} /></> : undefined }
          : { label: "Next run", value: "Paused", note: "Press Start to turn the timer on" },
        { label: "Last run", value: lastRun ? clock(lastRun.created_at) : "None yet", note: lastRun ? [dayWord(lastRun.created_at), lastRun.status === "failed" ? "Failed" : "Finished"].filter(Boolean).join(", ") : undefined },
        { label: "Repeats every", value: every(cadenceMins) },
        { label: "Footage", value: auto.footage.length, note: unindexed.length ? `${unindexed.length} not ready yet` : auto.footage.length ? "files ready" : "Add clips from Drive" },
      ]} />

      <div className="auto-bar">
        {auto.enabled
          ? <button type="button" className="btn is-quiet" onClick={() => save({ enabled: false }, "Paused.")} disabled={busy}>Pause</button>
          : <button type="button" className="btn" disabled={!canRun} onClick={() => void startAutomation()}>Start</button>}
        <button type="button" className={auto.enabled ? "btn" : "btn is-quiet"} onClick={runNow} disabled={!canRun}>Run now</button>
        <label>Repeat <select aria-label="How often to run" value={custom ? "custom" : cadenceMins} onChange={(e) => { if (e.target.value === "custom") { setCustomVal(String(presets.includes(cadenceMins) ? 30 : cadenceMins)); setCustomOpen(true); } else saveCadence(Number(e.target.value)); }}><option value={60}>Every hour</option><option value={1440}>Every day</option><option value={2880}>Every 2 days</option><option value={10080}>Every week</option><option value="custom">Custom minutes</option></select></label>
        {custom && <span className="auto-every"><input aria-label="Minutes between runs" type="number" min={5} max={1440} step={5} value={customOpen ? customVal : cadenceMins} onChange={(e) => { setCustomOpen(true); setCustomVal(e.target.value); }} /> min <button type="button" className="btn is-quiet" disabled={busy} onClick={() => saveCadence(Math.min(1440, Math.max(5, Number(customOpen ? customVal : cadenceMins) || 30)))}>Set timer</button></span>}
      </div>
      {status && <p role="status">{status}</p>}

      <section className="auto-section">
        <header><h3>{auto.enabled ? "Active" : "Paused"}</h3><span className="auto-count">{active.length}</span></header>
        {!auto.enabled && <p className="auto-hint">The timer is off, so none of these will run until you press Start.</p>}
        <div className="auto-grid">
          {active.map((x) => {
            const isRendering = rendering.some((r) => splitStyles(r.template).includes(x.id));
            return (
              <article key={x.id} className={auto.enabled ? "auto-card is-on" : "auto-card is-on is-paused"}>
                {thumbs[x.id] ? <HoverVideo key={thumbs[x.id]} src={thumbs[x.id]!} label={x.name} /> : <div className="auto-thumb auto-thumb-empty">{thumbs[x.id] === undefined ? "Loading preview" : "No video yet. The first one shows here when it finishes."}</div>}
                <div className="auto-body">
                  <div className="auto-name">{x.name}</div>
                  <span className={isRendering ? "auto-pill is-busy" : auto.enabled ? "auto-pill is-on" : "auto-pill"}>{isRendering ? "Rendering" : auto.enabled ? "Active" : "Paused"}</span>
                  {auto.enabled && auto.next_run_at && !isRendering && <p className="auto-when">Next <When at={auto.next_run_at} /></p>}
                  <button type="button" className="btn is-quiet" disabled={busy || active.length === 1} title={active.length === 1 ? "One style has to stay on. Use Pause to stop everything." : undefined} onClick={() => toggle(x.id, false)}>Turn off</button>
                </div>
              </article>
            );
          })}
        </div>

        <details className="auto-fold" open={inactiveOpen} onToggle={(e) => setInactiveOpen(e.currentTarget.open)}>
          <summary>Inactive <span className="auto-count">{inactive.length}</span></summary>
          <div><div className="auto-grid">
            {inactiveOpen && inactive.map((x) => (
              <article key={x.id} className="auto-card">
                {thumbs[x.id] ? <HoverVideo key={thumbs[x.id]} src={thumbs[x.id]!} label={x.name} /> : <div className="auto-thumb auto-thumb-empty">{thumbs[x.id] === undefined ? "Loading preview" : "No video yet"}</div>}
                <div className="auto-body">
                  <div className="auto-name">{x.name}</div>
                  {x.learned && <p className="auto-when">Reverse engineered</p>}
                  <button type="button" className="btn" disabled={busy} onClick={() => toggle(x.id, true)}>Turn on</button>
                </div>
              </article>
            ))}
          </div></div>
        </details>
      </section>

      <section className="auto-section">
        <header><h3>Footage</h3><span className="auto-count">{auto.footage.length} files</span></header>
        <div className="auto-bar">
          <button type="button" className="btn" onClick={() => choose(auto.footage.length > 0)} disabled={busy}>{auto.footage.length ? "Add from Drive" : "Choose from Drive"}</button>
          <button type="button" className="btn is-quiet" onClick={() => choose(false)} disabled={busy || !auto.footage.length}>Replace all</button>
          <button type="button" className="btn is-danger" onClick={() => save({ footage: [], enabled: false }, "Cleared.")} disabled={busy || !auto.footage.length}>Clear</button>
        </div>
        {auto.footage.length > 0 && <details className="auto-fold" style={{ marginTop: 0 }}><summary>Show files</summary><ul>{auto.footage.map((f) => <li key={f.id}>{f.name}{unindexed.includes(f.name) ? " (not ready yet)" : ""}</li>)}</ul></details>}
      </section>

      <details className="auto-fold auto-gens" open={gensOpen} onToggle={(e) => showGens(e.currentTarget.open)}>
        <summary>Generations <span className="auto-count">{videoCount} finished{rendering.length ? `, ${rendering.length} rendering` : ""}</span></summary>
        {gensOpen && <div>
        {!runs.length && <p className="auto-hint">Nothing here yet. Add footage, then press Start or Run now.</p>}
        <div className="auto-grid">
          {rendering.map((run) => (
            <article key={run.id} className="auto-card">
              <div className="auto-thumb auto-thumb-empty"><WorkingSpinner label="Rendering" /></div>
              <div className="auto-body"><div className="auto-name">{splitStyles(run.template).map(nameOf).join(" + ")}</div><p className="auto-when">Started <b>{clock(run.created_at)}</b></p></div>
            </article>
          ))}
          {finished.flatMap((run) => (ready[run.batch_id] || []).map((slug) => {
            const url = videoUrl(run.batch_id, slug); const name = nameOf(slug.replace(/-v\d$/, ""));
            return (
              <article key={run.id + slug} className="auto-card">
                <HoverVideo src={url} label={name} />
                <div className="auto-body">
                  <div className="auto-name">{name}</div>
                  <p className="auto-when"><b>{clock(run.created_at)}</b><br />{fullDate(run.created_at)}</p>
                  <div className="auto-actions"><a className="btn is-quiet" href={url} target="_blank" rel="noreferrer">Open</a>{deleteButtons(run)}</div>
                  <details className="auto-review"><summary>Approve or reject</summary><ReelFeedback batch={run.batch_id} template={slug} /></details>
                </div>
              </article>
            );
          }))}
        </div>
        {failed.length + noVideo.length > 0 && <details className="auto-fold"><summary>Didn't finish <span className="auto-count">{failed.length + noVideo.length}</span></summary><div>
          {[...failed, ...noVideo].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((run) => (
            <div key={run.id} className="auto-fail">
              <div><div className="auto-name">{splitStyles(run.template).map(nameOf).join(" + ")}</div><p className="auto-when"><When at={run.created_at} /></p></div>
              <div className="auto-actions">{deleteButtons(run)}</div>
              <small>{run.status !== "failed" ? "Finished, but its preview is no longer stored." : /at least 3 media/i.test(run.detail ?? "") ? "Not enough clips could be loaded from Drive." : (run.detail || "The render failed.").replace(/^SystemExit: /, "")}</small>
            </div>
          ))}
        </div></details>}
        </div>}
      </details>
    </div>
  );
}
