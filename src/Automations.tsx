import { useCallback, useEffect, useRef, useState } from "react";
import { ensureIndexed, failedNotice, indexedSet } from "./lib/autoIndex";
import { supabase } from "./lib/supabase";
import { openDrivePicker, warmDrivePicker } from "./lib/drivePicker";
import { encodeDriveItemsB64, type DriveFootageItem } from "./lib/driveFootage";

import { OneOffResult, TEMPLATES, VARIATION_COUNTS, WorkingSpinner, lastOneOff, listPreviewSlugs, makeOnce, useOneOffBusy } from "./ArchiveDriveCreate";
import UploadCreate from "./UploadCreate";
import ReelFeedback from "./ReelFeedback";
import HoverVideo from "./HoverVideo";
import { clock, countdown, dayWord, every, fullDate } from "./lib/time";
import "./automations.css";

// Each automation is its own style + footage + timer + switch. Pausing or
// running one never touches another, even when they share a style. The same form
// also makes videos just once, which used to be the separate Reel Generator.
type Automation = { id: string; name?: string | null; enabled: boolean; template: string; cadence_hours: number; cadence_minutes?: number | null; next_run_at?: string | null; footage: DriveFootageItem[]; last_run_at: string | null; last_batch_id: string | null; archived_at?: string | null; created_at?: string };
type Run = { id: string; automation_id: string; batch_id: string; template: string; status: string; source: string; created_at: string; detail: string | null };
type Style = { id: string; name: string; learned: boolean };
type Patch = Partial<Pick<Automation, "name" | "enabled" | "template" | "cadence_minutes" | "next_run_at" | "footage" | "archived_at">>;
const PREVIEW_BASE = import.meta.env.VITE_SUPABASE_URL + "/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/";
const splitStyles = (template: string) => [...new Set(template.split(",").map((x) => x.trim().split(":")[0]).filter(Boolean))];
const videoUrl = (batch: string, slug: string) => PREVIEW_BASE + batch + "/" + slug + ".mp4";
const minutesOf = (a: Automation) => a.cadence_minutes ?? a.cadence_hours * 60;
const inMinutes = (m: number) => new Date(Date.now() + m * 60000).toISOString();
const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;
const plain = (e: unknown) => {
  const m = (e as { message?: string })?.message ?? String(e);
  return /user_id_key|column .* does not exist|schema cache/i.test(m) ? "More than one automation needs the database update first. Nothing was changed." : m;
};
// Time only while it matters today; the day appears when it is another day.
const When = ({ at }: { at: string | number }) => <><b>{clock(at)}</b>{dayWord(at) ? " " + dayWord(at) : ""}</>;

export default function Automations() {
  const [autos, setAutos] = useState<Automation[] | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [ready, setReady] = useState<Record<string, string[]>>({});
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<"once" | "timer" | null>(null);
  const [gensOpen, setGensOpen] = useState(() => { try { return localStorage.getItem("dtm-generations-open") === "1"; } catch { return false; } });
  const showGens = (open: boolean) => { setGensOpen(open); try { localStorage.setItem("dtm-generations-open", open ? "1" : "0"); } catch { /* not remembered */ } };
  const [now, setNow] = useState(() => Date.now());
  const [status, setStatus] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [libraryStyles, setLibraryStyles] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => { void (async () => { try { const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } }; const r = await fetch("/.netlify/functions/style-library", { headers: { Authorization: "Bearer " + (data.session?.access_token ?? "") } }); const d = await r.json(); if (r.ok && Array.isArray(d.styles)) { const slug = (v?: string) => String(v ?? "").trim().toLowerCase().replace(/^reverse_engineer:/, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); const seen = new Set(TEMPLATES.flatMap(([v, l]) => [slug(v), slug(l)])); setLibraryStyles(d.styles.flatMap((s: { id?: string; name?: string; recreated?: boolean }) => { if (!s.id) return []; const id = String(s.id).replace(/^reverse_engineer:/i, ""); const name = String(s.name ?? id).replace(/^reverse_engineer:/i, ""); const keys = s.recreated ? [slug(id)] : [slug(id), slug(name)]; if (keys.some((k) => seen.has(k))) return []; keys.forEach((k) => seen.add(k)); return [{ id, name }]; })); } } catch { /* numbered-archive templates still work */ } })(); }, []);

  const styles: Style[] = [...TEMPLATES.map(([id, name]) => ({ id: String(id), name: String(name), learned: false })), ...libraryStyles.map((x) => ({ ...x, learned: true }))];
  const nameOf = (id: string) => styles.find((x) => x.id === id)?.name ?? id;
  const styleNames = (template: string) => splitStyles(template).map(nameOf).join(" + ");
  const titleOf = (a: Automation) => a.name?.trim() || styleNames(a.template);

  const loadRuns = useCallback(async () => {
    const { data } = await supabase!.from("reel_automation_runs").select("id,automation_id,batch_id,template,status,source,created_at,detail").order("created_at", { ascending: false }).limit(24);
    if (data) setRuns(data as Run[]);
  }, []);
  // "*" keeps the page working before and after the database update.
  const loadAutos = useCallback(async () => {
    const { data, error } = await supabase!.from("reel_automations").select("*").order("created_at");
    if (error) { setStatus("Automations unavailable: " + error.message); setAutos((x) => x ?? []); return; }
    setAutos((data as Automation[]).filter((a) => !a.archived_at));
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadAutos(); void loadRuns(); }, [loadAutos, loadRuns]);

  const say = (id: string, text: string) => setNotes((x) => ({ ...x, [id]: text }));
  const hold = (id: string, on: boolean) => setBusy((x) => ({ ...x, [id]: on }));

  // Writes only what changed, and only on this automation.
  async function save(a: Automation, patch: Patch, message = "Saved."): Promise<boolean> {
    setAutos((all) => (all ?? []).map((x) => x.id === a.id ? { ...x, ...patch } : x));
    const row: Record<string, unknown> = { ...patch, updated_at: new Date().toISOString() };
    if (patch.cadence_minutes) row.cadence_hours = Math.min(168, Math.max(1, Math.ceil(patch.cadence_minutes / 60)));
    const { error } = await supabase!.from("reel_automations").update(row).eq("id", a.id);
    if (error) { setAutos((all) => (all ?? []).map((x) => x.id === a.id ? a : x)); say(a.id, "Could not save: " + plain(error)); return false; }
    say(a.id, message);
    return true;
  }
  async function create(draft: { name: string; template: string; footage: DriveFootageItem[]; minutes: number }, start: boolean): Promise<string> {
    const m = draft.minutes;
    const { data, error } = await supabase!.from("reel_automations").insert({ ...(draft.name ? { name: draft.name } : {}), template: draft.template, footage: draft.footage, cadence_minutes: m, cadence_hours: Math.min(168, Math.max(1, Math.ceil(m / 60))), enabled: false }).select("*").single();
    if (error) return plain(error);
    const made = data as Automation;
    setAutos((all) => [...(all ?? []), made]); setAdding(null);
    if (start) void startOne(made);
    else { say(made.id, "Saved, not running."); void indexPool(made.id, made.footage); }
    return "";
  }
  async function indexPool(id: string, footage: DriveFootageItem[]) {
    // The timer can only use clips that are indexed, so do it as soon as they are chosen.
    try { const r = await ensureIndexed(footage.filter((f) => f.kind !== "photo"), () => {}); if (r.failed.length) say(id, failedNotice(r.failed)); } catch { /* Run now tries again and reports */ }
  }
  async function fireAutomation(payload: Record<string, unknown>) { const { data: sess } = (await supabase?.auth.getSession()) ?? { data: { session: null } }; const r = await fetch("/.netlify/functions/automation-fire", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (sess.session?.access_token ?? "") }, body: JSON.stringify(payload) }); return { ok: r.ok, status: r.status, error: r.ok ? "" : (await r.text()).slice(0, 200) }; }
  async function startOne(a: Automation) { const patch = { enabled: true, next_run_at: inMinutes(minutesOf(a)) }; if (await save(a, patch, "Started.")) await runNow({ ...a, ...patch }); }
  async function runNow(a: Automation) {
    if (!a.footage.length || busy[a.id]) return;
    hold(a.id, true); say(a.id, "Getting clips ready…");
    try {
      const photos = a.footage.filter((f) => f.kind === "photo");
      const ensured = await ensureIndexed(a.footage.filter((f) => f.kind !== "photo"), (t: string) => say(a.id, t));
      const ok = new Set([...photos, ...ensured.indexed].map((f) => f.id));
      if (!ok.size) throw new Error(failedNotice(ensured.failed) || "None of these clips could be read.");
      const list = splitStyles(a.template), last = runs.find((r) => r.automation_id === a.id && list.includes(r.template))?.template;
      const style = list.length > 1 && last ? list[(list.indexOf(last) + 1) % list.length] : (list[0] || "auto");
      const res = await fireAutomation({ kind: "numbered_archive", style: "numbered_archive", style_name: style, mode: "plan", photo_urls: [], video_urls: [], batch_id: "autorun-" + a.id + "-" + Date.now(), automation_id: a.id, cadence_minutes: minutesOf(a), source: "manual", drive_items_b64: encodeDriveItemsB64(a.footage.filter((f) => ok.has(f.id)).slice(0, 20)) /* the engine reads the whole pool from this automation; this only has to be valid */, auto_render: true, variations: 1 });
      if (!res.ok) throw new Error("Run failed (" + res.status + ")" + (res.error ? ": " + res.error : "") + ". Nothing was rendered.");
      say(a.id, (ensured.failed.length ? failedNotice(ensured.failed) + " " : "") + "Sent. It shows as rendering in about a minute.");
      setTimeout(loadRuns, 15000); setTimeout(loadRuns, 60000);
    } catch (e) { say(a.id, e instanceof Error ? e.message : "Run failed."); }
    hold(a.id, false);
  }
  async function remove(a: Automation) {
    if (!window.confirm(`Remove "${titleOf(a)}"? It stops running. Its finished videos stay.`)) return;
    if (await save(a, { enabled: false, archived_at: new Date().toISOString() }, "")) { setAutos((all) => (all ?? []).filter((x) => x.id !== a.id)); setEditing(null); }
  }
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

  // Clock for the countdowns.
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // Keep every timer true without a reload. Only the timer fields are refreshed,
  // so nothing you are changing on this page is overwritten.
  const anyBusy = useRef(false);
  useEffect(() => { anyBusy.current = Object.values(busy).some(Boolean); }, [busy]);
  useEffect(() => {
    const t = setInterval(async () => {
      if (anyBusy.current || document.hidden) return;
      const { data } = await supabase!.from("reel_automations").select("id,next_run_at,last_run_at,last_batch_id");
      if (data && !anyBusy.current) setAutos((all) => all && all.map((a) => ({ ...a, ...(data as Automation[]).find((x) => x.id === a.id) })));
      void loadRuns();
    }, 30000);
    return () => clearInterval(t);
  }, [loadRuns]);

  // Each card shows its own latest video, or the style's latest if it has none yet.
  const wanted = (autos ?? []).map((a) => a.id + "=" + splitStyles(a.template).join("+")).join(",");
  const newest = runs.find((r) => r.status !== "failed" && r.status !== "running")?.batch_id ?? "";
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void (async () => {
      const [a, b] = await Promise.all([
        supabase!.from("reel_automation_runs").select("automation_id,batch_id,template,created_at").neq("status", "failed").order("created_at", { ascending: false }).limit(200),
        supabase!.from("dtm_render_batches").select("batch_id,template,created_at").order("created_at", { ascending: false }).limit(150),
      ]);
      const past = ([...(a.data ?? []), ...(b.data ?? [])] as Array<{ automation_id?: string; batch_id: string; template: string; created_at: string }>).sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
      const seen = new Map<string, Promise<string[]>>();
      const list = (batch: string) => { if (!seen.has(batch)) seen.set(batch, listPreviewSlugs(batch)); return seen.get(batch)!; };
      await Promise.all(wanted.split(",").map(async (key) => {
        const [id, joined] = key.split("="), ids = joined.split("+");
        const fits = past.filter((r) => splitStyles(String(r.template)).some((t) => ids.includes(t)));
        let url: string | null = null;
        for (const row of [...fits.filter((r) => r.automation_id === id).slice(0, 3), ...fits.filter((r) => r.automation_id !== id).slice(0, 4)]) {
          const slug = (await list(row.batch_id)).find((x) => ids.some((t) => x === t || x.startsWith(t + "-v")));
          if (slug) { url = videoUrl(row.batch_id, slug); break; }
        }
        if (live) setThumbs((prev) => prev[id] === url ? prev : { ...prev, [id]: url });
      }));
    })();
    return () => { live = false; };
  }, [wanted, newest]);

  if (!autos) return <div className="auto"><h2>Automations</h2><WorkingSpinner /></div>;
  const rendering = runs.filter((r) => r.status === "running" && !(ready[r.batch_id] || []).length);
  const finished = runs.filter((r) => (ready[r.batch_id] || []).length);
  const failed = runs.filter((r) => r.status === "failed" && !(ready[r.batch_id] || []).length);
  const noVideo = runs.filter((r) => r.status !== "running" && r.status !== "failed" && !(ready[r.batch_id] || []).length);
  const videoCount = finished.reduce((n, r) => n + ready[r.batch_id].length, 0);
  const runName = (run: Run) => { const a = autos.find((x) => x.id === run.automation_id); return a?.name?.trim() || styleNames(run.template); };
  const deleteButtons = (run: Run) => confirming === run.id
    ? <><button type="button" className="btn is-danger" onClick={() => deleteGeneration(run)} disabled={deleting === run.id}>{deleting === run.id ? "Deleting…" : (ready[run.batch_id] || []).length > 1 ? `Delete all ${ready[run.batch_id].length} from this run` : "Confirm delete"}</button><button type="button" className="btn is-quiet" onClick={() => setConfirming(null)}>Cancel</button></>
    : <button type="button" className="btn is-danger" onClick={() => setConfirming(run.id)} aria-label={"Delete " + runName(run)}>Delete</button>;

  const running = autos.filter((a) => a.enabled), paused = autos.filter((a) => !a.enabled);
  const selected = autos.find((a) => a.id === editing);

  const card = (a: Automation) => {
    const isRendering = rendering.some((r) => r.automation_id === a.id), left = a.next_run_at ? new Date(a.next_run_at).getTime() - now : null;
    return (
      <article key={a.id} className={a.enabled ? "auto-card is-on" : "auto-card"}>
        {thumbs[a.id] ? <HoverVideo key={thumbs[a.id]} src={thumbs[a.id]!} label={titleOf(a)} /> : <div className="auto-thumb auto-thumb-empty">{thumbs[a.id] === undefined ? "Loading preview" : "No video yet. The first one shows here when it finishes."}</div>}
        <div className="auto-body">
          <div className="auto-name">{titleOf(a)}</div>
          <span className={isRendering ? "auto-pill is-busy" : a.enabled ? "auto-pill is-on" : "auto-pill"}>{isRendering ? "Rendering" : a.enabled ? "Running" : "Paused"}</span>
          <p className="auto-when">{a.name?.trim() && <>{styleNames(a.template)}<br /></>}
            {a.footage.length ? files(a.footage.length) : "No footage yet"}, every {every(minutesOf(a))}
            {a.enabled && left !== null && <><br />Next in <b>{left <= 0 ? "a few minutes" : countdown(left)}</b></>}</p>
          <div className="auto-actions">
            {a.enabled
              ? <button type="button" className="btn is-quiet" disabled={busy[a.id]} onClick={() => void save(a, { enabled: false }, "Paused. The others keep going.")}>Pause</button>
              : <button type="button" className="btn" disabled={busy[a.id] || !a.footage.length} onClick={() => void startOne(a)}>Start</button>}
            <button type="button" className="btn is-quiet" disabled={busy[a.id] || !a.footage.length} onClick={() => void runNow(a)}>Run now</button>
            <button type="button" className="btn is-quiet" onClick={() => { setAdding(null); setEditing(editing === a.id ? null : a.id); }} aria-expanded={editing === a.id}>Edit</button>
          </div>
          {notes[a.id] && <p role="status" className="auto-when">{notes[a.id]}</p>}
        </div>
      </article>
    );
  };

  return (
    <div className="auto">
      <div className="auto-head">
        <h2>Automations</h2>
        <div className="auto-actions auto-new"><button type="button" className="btn" onClick={() => { setEditing(null); setAdding("once"); }} disabled={adding === "once"}>Make a video now</button>
          <button type="button" className="btn is-quiet" onClick={() => { setEditing(null); setAdding("timer"); }} disabled={adding === "timer"}>New automation</button></div>
      </div>
      <p className="auto-hint">Make a video once, or put it on a timer. Each automation has its own style, footage and timer.</p>
      {status && <p role="status">{status}</p>}

      {adding && <Editor key={adding} once={adding === "once"} styles={styles} pools={autos.filter((a) => a.footage.length).map((a) => ({ id: a.id, name: titleOf(a), footage: a.footage }))} onCreate={create} onClose={() => setAdding(null)} />}
      {selected && <Editor key={selected.id} auto={selected} title={titleOf(selected)} styles={styles} pools={[]} busy={!!busy[selected.id]} onSave={(patch) => save(selected, patch)} onFootage={(f) => void indexPool(selected.id, f)}
        onCopy={() => void create({ name: titleOf(selected) + " copy", template: selected.template, footage: selected.footage, minutes: minutesOf(selected) }, false).then((err) => { if (err) say(selected.id, err); else setEditing(null); })}
        onRemove={() => void remove(selected)} onClose={() => setEditing(null)} />}

      <OneOffResult nameOf={nameOf} />

      <section className="auto-section">
        <header><h3>Running</h3><span className="auto-count">{running.length}</span></header>
        {running.length ? <div className="auto-grid">{running.map(card)}</div> : <p className="auto-hint">{autos.length ? "Nothing is on a timer right now. Press Start on any automation below." : "Nothing here yet. Press New automation to set up your first one."}</p>}
      </section>
      {paused.length > 0 && <section className="auto-section">
        <header><h3>Paused</h3><span className="auto-count">{paused.length}</span></header>
        <div className="auto-grid">{paused.map(card)}</div>
      </section>}

      <details className="auto-fold auto-gens" open={gensOpen} onToggle={(e) => showGens(e.currentTarget.open)}>
        <summary>Generations <span className="auto-count">{videoCount} finished{rendering.length ? `, ${rendering.length} rendering` : ""}</span></summary>
        {gensOpen && <div>
        {!runs.length && <p className="auto-hint">Nothing here yet. Start an automation or press Run now.</p>}
        <div className="auto-grid">
          {rendering.map((run) => (
            <article key={run.id} className="auto-card">
              <div className="auto-thumb auto-thumb-empty"><WorkingSpinner label="Rendering" /></div>
              <div className="auto-body"><div className="auto-name">{runName(run)}</div><p className="auto-when">Started <b>{clock(run.created_at)}</b></p></div>
            </article>
          ))}
          {finished.flatMap((run) => (ready[run.batch_id] || []).map((slug) => {
            const url = videoUrl(run.batch_id, slug); const name = nameOf(slug.replace(/-v\d$/, ""));
            return (
              <article key={run.id + slug} className="auto-card">
                <HoverVideo src={url} label={name} />
                <div className="auto-body">
                  <div className="auto-name">{runName(run)}</div>
                  {runName(run) !== name && <p className="auto-when">{name}</p>}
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
              <div><div className="auto-name">{runName(run)}</div><p className="auto-when"><When at={run.created_at} /></p></div>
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

type Pool = { id: string; name: string; footage: DriveFootageItem[] };
function Editor({ auto, once: startOnce = false, title, styles, pools, busy = false, onSave, onFootage, onCreate, onCopy, onRemove, onClose }: { auto?: Automation; once?: boolean; title?: string; styles: Style[]; pools: Pool[]; busy?: boolean; onSave?: (p: Patch) => Promise<boolean>; onFootage?: (f: DriveFootageItem[]) => void; onCreate?: (d: { name: string; template: string; footage: DriveFootageItem[]; minutes: number }, start: boolean) => Promise<string>; onCopy?: () => void; onRemove?: () => void; onClose: () => void }) {
  const [name, setName] = useState(auto?.name ?? "");
  const [once, setOnce] = useState(startOnce);
  const [last] = useState(() => startOnce ? lastOneOff() : null);
  const [cuts, setCuts] = useState(last?.variations ?? 1);
  const making = useOneOffBusy();
  const [picked, setPicked] = useState<string[]>(auto ? splitStyles(auto.template) : last?.files.length ? [last.template] : []);
  const [footage, setFootage] = useState<DriveFootageItem[]>(auto?.footage ?? last?.files ?? []);
  const [minutes, setMinutes] = useState(String(auto ? minutesOf(auto) : 1440));
  const [find, setFind] = useState("");
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  const [tried, setTried] = useState(false);
  const [notReady, setNotReady] = useState<string[]>([]);
  const presets = ["60", "1440", "2880", "10080"];
  const [custom, setCustom] = useState(!presets.includes(minutes));
  const top = useRef<HTMLElement>(null);
  useEffect(() => { warmDrivePicker(); }, []);
  useEffect(() => { top.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, []);
  useEffect(() => {
    let live = true;
    const clips = footage.filter((f) => f.kind !== "photo");
    if (clips.length) void indexedSet(clips.map((f) => f.id)).then((ok) => { if (live) setNotReady(clips.filter((f) => !ok.has(f.id)).map((f) => f.id)); }).catch(() => {});
    return () => { live = false; };
  }, [footage]);
  const mins = Math.min(10080, Math.max(5, Math.round(Number(minutes)) || 0));
  const problem = !picked.length ? "Choose a style." : !footage.length ? "Choose footage from Drive." : !once && Number(minutes) < 5 ? "The shortest repeat is 5 minutes." : "";
  const single = picked[0] === "all_versions" || picked[0] === "youtubelong";
  const shown = styles.filter((s) => picked.includes(s.id) || s.name.toLowerCase().includes(find.trim().toLowerCase()));
  shown.sort((a, b) => Number(picked.includes(b.id)) - Number(picked.includes(a.id)) || Number(b.learned) - Number(a.learned));

  async function choose(add: boolean) {
    try {
      const got = await openDrivePicker();
      if (got?.length) setFootage(add ? [...footage, ...got.filter((f) => !footage.some((x) => x.id === f.id))] : got);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Google Drive did not open."); }
  }
  async function submit(start: boolean) {
    setTried(true); if (problem) return;
    if (once) { makeOnce({ files: footage, template: picked[0], variations: single ? 1 : cuts }); onClose(); return; }
    setWorking(true); setMessage("");
    const template = picked.join(",");
    if (auto) {
      const timer = mins !== minutesOf(auto), clips = footage !== auto.footage;
      const ok = await onSave!({ name: name.trim() || null, template, footage, ...(timer ? { cadence_minutes: mins, ...(auto.enabled ? { next_run_at: inMinutes(mins) } : {}) } : {}) });
      if (ok) { if (clips) onFootage?.(footage); onClose(); return; }
      setMessage("Could not save. Try again.");
    } else { const err = await onCreate!({ name: name.trim(), template, footage, minutes: mins }, start); if (!err) return; setMessage(err); }
    setWorking(false);
  }
  const off = working || busy;
  const heading = auto ? "Edit " + title : once ? "Make a video now" : "New automation";
  return (
    <section className="auto-edit" ref={top} aria-label={heading}>
      <header><h3>{heading}</h3><button type="button" className="btn is-quiet" onClick={onClose}>Close</button></header>

      <fieldset><legend>Style</legend>
        <input type="search" aria-label="Find a style" placeholder="Find a style" value={find} onChange={(e) => setFind(e.target.value)} />
        <div className="auto-styles">{shown.map((s) => <button key={s.id} type="button" aria-pressed={picked.includes(s.id)} onClick={() => setPicked((p) => once ? [s.id] : p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id])}>{s.name}{s.learned && <small>Yours</small>}</button>)}
          {!shown.length && <p className="auto-hint">No style matches that.</p>}</div>
        {picked.length > 1 && <p className="auto-when">Every run makes one video in each of these {picked.length} styles.</p>}
      </fieldset>

      <fieldset><legend>Footage <span className="auto-count">{files(footage.length)}</span></legend>
        <div className="auto-actions">
          <button type="button" className={footage.length ? "btn is-quiet" : "btn"} disabled={off} onClick={() => void choose(true)}>{footage.length ? "Add from Drive" : "Choose from Drive"}</button>
          {footage.length > 0 && <button type="button" className="btn is-quiet" disabled={off} onClick={() => void choose(false)}>Replace all</button>}
          {footage.length > 0 && <button type="button" className="btn is-quiet" disabled={off} onClick={() => setFootage([])}>Clear</button>}
          {pools.length > 0 && <select aria-label="Use the footage of another automation" value="" disabled={off} onChange={(e) => { const p = pools.find((x) => x.id === e.target.value); if (p) setFootage(p.footage); }}><option value="">Copy from another automation</option>{pools.map((p) => <option key={p.id} value={p.id}>{p.name} ({files(p.footage.length)})</option>)}</select>}
        </div>
        {once && picked.length > 0 && <div className="auto-upload"><p className="auto-when">Clips on this device instead? They upload, then the video starts on its own in the style above.</p><UploadCreate template={picked[0]} /></div>}
        {footage.length > 0 && <details className="auto-files"><summary>Show files{notReady.length ? ` (${notReady.length} not ready yet)` : ""}</summary><ul>{footage.map((f) => <li key={f.id}>{f.name}{notReady.includes(f.id) ? " (not ready yet)" : ""}</li>)}</ul></details>}
      </fieldset>

      <div className="auto-two">
        <label>When <span><select value={once ? "once" : custom ? "custom" : minutes} onChange={(e) => { const only = e.target.value === "once"; setOnce(only); if (only) setPicked((p) => p.slice(0, 1)); else if (e.target.value === "custom") setCustom(true); else { setCustom(false); setMinutes(e.target.value); } }}>{!auto && <option value="once">Just once, now</option>}<option value="60">Every hour</option><option value="1440">Every day</option><option value="2880">Every 2 days</option><option value="10080">Every week</option><option value="custom">Custom minutes</option></select>
          {custom && !once && <input aria-label="Minutes between runs" type="number" min={5} max={10080} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} />}</span></label>
        {once ? <label>How many <span><select value={single ? 1 : cuts} disabled={single} onChange={(e) => setCuts(Number(e.target.value))}>{VARIATION_COUNTS.map((n) => <option key={n} value={n}>{n === 1 ? "1 version" : `${n} versions`}</option>)}</select></span></label>
          : <label>Name (optional) <input value={name} maxLength={80} placeholder={picked.length ? picked.map((id) => styles.find((s) => s.id === id)?.name ?? id).join(" + ") : "Home games"} onChange={(e) => setName(e.target.value)} /></label>}
      </div>

      <div className="auto-actions">
        {auto ? <button type="button" className="btn" disabled={off} onClick={() => void submit(false)}>Save changes</button>
          : once ? <button type="button" className="btn" disabled={off || making} onClick={() => void submit(true)}>{making ? "Still getting the last one ready…" : "Make it"}</button>
          : <><button type="button" className="btn" disabled={off} onClick={() => void submit(true)}>Create and start</button><button type="button" className="btn is-quiet" disabled={off} onClick={() => void submit(false)}>Create paused</button></>}
        {onCopy && <button type="button" className="btn is-quiet" disabled={off} onClick={onCopy}>Duplicate</button>}
        {onRemove && <button type="button" className="btn is-danger" disabled={off} onClick={onRemove}>Remove</button>}
      </div>
      {(tried && problem || message) && <p role="status">{tried && problem ? problem : message}</p>}
    </section>
  );
}
