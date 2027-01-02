import { useCallback, useEffect, useState } from "react"
import type { FormEvent } from "react"
import { supabase } from "./lib/supabase"
import { PLATFORMS, platformOf, type Platform, type Profile } from "./lib/profilePreview"
import ProfilePosts from "./ProfilePosts"
import "./automations.css"
import "./recreate.css"
import "./profile-preview.css"

// A username and a platform -> their public posts, next to what those posts could be.
type Row = { id: string; platform: Platform; handle: string; status: "running" | "done" | "failed"; error: string | null; profile: Profile | null; created_at: string }
const FIELDS = "id,platform,handle,status,error,profile,created_at"
const SERVER = import.meta.env.VITE_SUPABASE_URL + "/functions/v1/profile-preview"
const GIVE_UP = 170000

export default function ProfilePreview({ organizationId }: { organizationId: string }) {
  const [platform, setPlatform] = useState<Platform>("instagram")
  const [handle, setHandle] = useState("")
  const [row, setRow] = useState<Row | null>(null)
  const [recent, setRecent] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState("")

  const loadRecent = useCallback(async () => {
    // Instagram's picture links stop working after a few days, so older ones are not offered.
    const { data } = await supabase!.from("profile_previews").select(FIELDS).eq("organization_id", organizationId).eq("status", "done").gt("created_at", new Date(Date.now() - 2 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(12)
    const seen = new Set<string>()
    setRecent(((data ?? []) as Row[]).filter((r) => { const k = r.platform + r.handle.toLowerCase(); return seen.has(k) ? false : seen.add(k) }))
  }, [organizationId])
  useEffect(() => { const t = setTimeout(() => void loadRecent(), 0); return () => clearTimeout(t) }, [loadRecent])

  // Follow the one being read.
  const waiting = row?.status === "running" ? row.id : ""
  useEffect(() => {
    if (!waiting) return
    const began = Date.now()
    const t = setInterval(async () => {
      const { data } = await supabase!.from("profile_previews").select(FIELDS).eq("id", waiting).maybeSingle()
      const next = data as Row | null
      if (next && next.status !== "running") { setRow(next); if (next.status === "done") void loadRecent() }
      else if (Date.now() - began > GIVE_UP) setRow((r) => r && { ...r, status: "failed", error: "That took too long. Try again." })
    }, 2000)
    return () => clearInterval(t)
  }, [waiting, loadRecent])

  async function look(p: Platform, name: string, again = false) {
    setBusy(true); setNote("")
    try {
      const { data: auth } = await supabase!.auth.getSession()
      const r = await fetch(SERVER, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (auth.session?.access_token ?? "") }, body: JSON.stringify({ platform: p, handle: name, organization: organizationId, again }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Something went wrong. Try again.")
      const { data } = await supabase!.from("profile_previews").select(FIELDS).eq("id", d.id).single()
      setRow(data as Row)
    } catch (e) { setNote(e instanceof Error ? e.message : "Something went wrong. Try again.") }
    finally { setBusy(false) }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); if (handle.trim()) void look(platform, handle.trim()) }
  const type = (v: string) => { setHandle(v); const p = platformOf(v); if (p) setPlatform(p) }
  const source = useCallback((what: string) => `${SERVER}?id=${row?.id}&m=${what}`, [row?.id])
  const chosen = PLATFORMS.find((p) => p.id === platform)!

  return <div className="auto re pv">
    <div className="auto-head"><h2>Profile Preview</h2></div>
    <p className="auto-hint">Enter a club’s username to see its own photos and videos in your styles, next to what it posts now.</p>
    <form className="re-start" onSubmit={submit}>
      <fieldset className="pv-platforms"><legend>Platform</legend>{PLATFORMS.map((p) => <label key={p.id} className={platform === p.id ? "is-on" : ""}><input type="radio" name="platform" checked={platform === p.id} onChange={() => setPlatform(p.id)} />{p.name}</label>)}</fieldset>
      <div className="re-link"><label className="re-field">{chosen.name} {chosen.hint}, or a link<input value={handle} onChange={(e) => type(e.target.value)} placeholder="@yourclub" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
        <button className="btn re-go" disabled={busy || !!waiting || !handle.trim()}>{busy || waiting ? "Looking…" : "Show me"}</button></div>
      {note && <p className="re-gap" role="alert">{note}</p>}
      {recent.length > 0 && <div className="pv-recent"><span>Recent</span>{recent.map((r) => <button type="button" key={r.id} className="btn is-quiet" onClick={() => { setRow(r); setPlatform(r.platform); setHandle(r.handle) }}>{r.profile?.name || r.handle}</button>)}</div>}
    </form>
    {waiting && <div className="re-job" role="status"><p>Collecting @{row!.handle}’s latest posts. This usually takes under a minute.</p><div className="re-bar"><i className="pv-wait" key={waiting} /></div></div>}
    {row?.status === "failed" && <div className="re-job" role="alert"><p>{row.error}</p><button className="btn is-quiet" disabled={busy} onClick={() => void look(row.platform, row.handle, true)}>Try again</button></div>}
    {row?.status === "done" && row.profile && <><ProfilePosts key={row.id} profile={row.profile} src={source} />
      <p className="pv-foot">An example made from public posts. Get the club’s okay before you publish any of it. <button className="pl-link" disabled={busy} onClick={() => void look(row.platform, row.handle, true)}>Check again</button></p></>}
  </div>
}
