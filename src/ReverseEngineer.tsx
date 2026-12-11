import { useState } from "react"
import { RENDER_WEBHOOK_URL } from "./lib/engine"

// Our version of the shot-by-shot breakdown idea from JuneYaooo/rea-video
// (Apache-2.0, attributed in motion content_engine/REVERSE_ENGINEER.md).
// One step: paste a reference, name the style, GitHub analyzes it and
// saves a style our own footage can use. Nothing is posted or rendered.
export default function ReverseEngineer() {
  const [referenceUrl, setReferenceUrl] = useState("")
  const [styleName, setStyleName] = useState("")
  const [notes, setNotes] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")

  async function submit() {
    const url = referenceUrl.trim()
    if (!/^https?:\/\//i.test(url)) { setMessage("Paste a reference video link first."); return }
    if (!RENDER_WEBHOOK_URL) { setMessage("Engine webhook is not configured (VITE_MAKE_RENDER_WEBHOOK_URL)."); return }
    setBusy(true); setMessage("")
    try {
      const batchId = "reverse-" + Date.now().toString(36)
      const res = await fetch(RENDER_WEBHOOK_URL, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          style: "reverse_engineer", mode: "analyze", batch_id: batchId,
          reference_url: url, video_urls: url,
          style_name: styleName.trim() || "Reverse engineered style", notes: notes.trim(),
        }),
      })
      if (!res.ok) throw new Error("Engine webhook answered " + res.status + ".")
      setMessage("Analyzing shot by shot in GitHub. The saved style will appear in the style library when it finishes — no render or post is triggered.")
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not start analysis.")
    } finally { setBusy(false) }
  }

  return <>
    <div className="pl-title"><div><span className="pl-kicker">REVERSE ENGINEER</span>
      <h1>Turn any reference<br /><em>into your style.</em></h1>
      <p>Paste a reel or video link. GitHub breaks it down shot by shot — cuts, pacing, captions, camera, colour and beats — and saves a DateTheMoment style your own footage can use.</p></div></div>
    <section className="pl-panel">
      <h2>Reference video</h2>
      <label style={{ display: "block", margin: "14px 0" }}>Video link<input style={{ display: "block", width: "100%", marginTop: 6, padding: 10 }} value={referenceUrl} onChange={(e) => setReferenceUrl(e.target.value)} placeholder="https://…" /></label>
      <label style={{ display: "block", margin: "14px 0" }}>Style name<input style={{ display: "block", width: "100%", marginTop: 6, padding: 10 }} value={styleName} onChange={(e) => setStyleName(e.target.value)} placeholder="e.g. Fast matchday hook" /></label>
      <label style={{ display: "block", margin: "14px 0" }}>What should we pay attention to? (optional)<textarea style={{ display: "block", width: "100%", marginTop: 6, padding: 10 }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Captions, pacing, colour…" /></label>
      <div className="pl-actions"><button className="pl-primary" disabled={busy} onClick={submit}>{busy ? "Starting…" : "Reverse engineer"}</button></div>
      {message && <p role="status">{message}</p>}
    </section>
  </>
}
