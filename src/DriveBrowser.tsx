import { useCallback, useEffect, useRef, useState } from "react"
import { fetchPage, DriveSignInError, type Accept, type DriveEntry, type Place } from "./lib/driveList"
import "./drive-browser.css"

// The platform's own Drive picker for phones and tablets: tap as many clips as
// you want, or a whole folder at once. Choices stay while moving between folders.
const HOMES: Place[] = [{ kind: "folder", id: "root", name: "My Drive" }, { kind: "shared", id: "", name: "Shared with me" }, { kind: "drives", id: "", name: "Shared drives" }]
const length = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`

type Props = { accept: Accept; max: number; firstToken: Promise<string>; connect: (fresh: boolean) => Promise<string>; onDone: (picked: DriveEntry[] | null) => void }
export default function DriveBrowser({ accept, max, firstToken, connect, onDone }: Props) {
  const dialog = useRef<HTMLDialogElement>(null), request = useRef(0)
  const [token, setToken] = useState("")
  const [path, setPath] = useState<Place[]>([HOMES[0]])
  const [typed, setTyped] = useState("")
  const [search, setSearch] = useState("")
  const [entries, setEntries] = useState<DriveEntry[]>([])
  const [next, setNext] = useState("")
  const [loading, setLoading] = useState(true)
  const [selecting, setSelecting] = useState(false)
  const [error, setError] = useState("")
  const [chosen, setChosen] = useState<Map<string, DriveEntry>>(new Map())
  const place = path[path.length - 1]
  const one = accept === "videos" ? "video" : accept === "photos" ? "photo" : "file"
  const count = (n: number) => `${n} ${one}${n === 1 ? "" : "s"}`

  useEffect(() => {
    const box = dialog.current!, before = document.body.style.overflow
    box.showModal(); document.body.style.overflow = "hidden"
    return () => { document.body.style.overflow = before }
  }, [])
  const signIn = useCallback((asked: Promise<string>) => {
    asked.then((t) => { setError(""); setToken(t) }).catch(() => { setToken(""); setLoading(false); setError("Connect your Google Drive to see your files.") })
  }, [])
  useEffect(() => { signIn(firstToken) }, [firstToken, signIn])
  useEffect(() => { const t = setTimeout(() => setSearch(typed.trim()), 350); return () => clearTimeout(t) }, [typed])

  const trouble = useCallback((e: unknown) => { if (e instanceof DriveSignInError) setToken(""); setError(e instanceof Error ? e.message : "Google Drive did not answer. Try again.") }, [])
  const open = useCallback(async () => {
    const mine = ++request.current
    setLoading(true); setError(""); setEntries([]); setNext("")
    try { const page = await fetchPage(token, place, search, accept); if (mine === request.current) { setEntries(page.entries); setNext(page.next) } }
    catch (e) { if (mine === request.current) trouble(e) }
    if (mine === request.current) setLoading(false)
  }, [token, place, search, accept, trouble])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (token) void open() }, [token, open])

  const merge = (a: DriveEntry[], b: DriveEntry[]) => [...a, ...b.filter((x) => !a.some((y) => y.id === x.id))]
  async function more() {
    const mine = request.current
    setLoading(true)
    try { const page = await fetchPage(token, place, search, accept, next); if (mine === request.current) { setEntries((all) => merge(all, page.entries)); setNext(page.next) } }
    catch (e) { if (mine === request.current) trouble(e) }
    if (mine === request.current) setLoading(false)
  }
  const files = entries.filter((e) => !e.folder), folders = entries.filter((e) => e.folder)
  const allOn = files.length > 0 && !next && files.every((f) => chosen.has(f.id))
  function toggle(f: DriveEntry) {
    if (!chosen.has(f.id) && chosen.size >= max) { setError(`You can add up to ${max} at a time.`); return }
    setError("")
    setChosen((all) => { const now = new Map(all); if (!now.delete(f.id)) now.set(f.id, f); return now })
  }
  // Everything in this folder, including what has not been shown yet.
  async function all() {
    if (allOn) { setChosen((c) => { const now = new Map(c); files.forEach((f) => now.delete(f.id)); return now }); return }
    const mine = request.current
    let list = entries, cursor = next
    setSelecting(true); setError("")
    try {
      while (cursor && list.filter((e) => !e.folder && !chosen.has(e.id)).length + chosen.size < max) {
        const page = await fetchPage(token, place, search, accept, cursor)
        if (mine !== request.current) return
        list = merge(list, page.entries); cursor = page.next
      }
      setEntries(list); setNext(cursor)
      const now = new Map(chosen); let skipped = false
      for (const f of list) if (!f.folder && !now.has(f.id)) { if (now.size < max) now.set(f.id, f); else skipped = true }
      setChosen(now)
      if (skipped || cursor) setError(`You can add up to ${max} at a time, so the first ${max} are chosen.`)
    } catch (e) { if (mine === request.current) trouble(e) } finally { setSelecting(false) }
  }
  const go = (to: Place[]) => { setTyped(""); setSearch(""); setPath(to) }

  return <dialog ref={dialog} className="drv" aria-label="Choose from Google Drive" onCancel={(e) => { e.preventDefault(); onDone(null) }}>
    <header className="drv-top">
      <div className="drv-row"><h2>Google Drive</h2><button type="button" className="drv-plain" onClick={() => onDone(null)}>Cancel</button></div>
      {token && <>
        <input type="search" aria-label="Search your Drive" placeholder="Search your Drive" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <div className="drv-tabs">{HOMES.map((h) => <button key={h.name} type="button" aria-pressed={!search && path[0].name === h.name} disabled={selecting} onClick={() => go([h])}>{h.name}</button>)}</div>
        <div className="drv-row">
          <nav aria-label="Folder" className="drv-path">{search ? <b>Results for “{search}”</b> : path.map((p, i) => i === path.length - 1 ? <b key={i}>{p.name}</b> : <span key={i}><button type="button" className="drv-plain" disabled={selecting} onClick={() => go(path.slice(0, i + 1))}>{p.name}</button> / </span>)}</nav>
          {files.length > 0 && <button type="button" className="drv-plain drv-all" disabled={selecting || loading} onClick={() => void all()}>{selecting ? "Selecting…" : allOn ? "Deselect all" : "Select all"}</button>}
        </div></>}
    </header>

    <div className="drv-list" aria-busy={loading}>
      {error && <p role="status" className="drv-note">{error}</p>}
      {!token && error && <button type="button" className="drv-go" onClick={() => signIn(connect(true))}>Connect Google Drive</button>}
      {token && error && !entries.length && !loading && <button type="button" className="drv-plain" onClick={() => void open()}>Try again</button>}
      {folders.length > 0 && <div className="drv-folders">{folders.map((f) => <button key={f.id} type="button" disabled={selecting} onClick={() => go([...(search ? [HOMES[0]] : path), { kind: "folder", id: f.id, name: f.name, driveId: f.driveId || undefined }])}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M3 6a2 2 0 0 1 2-2h4.6l2 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg><span>{f.name}</span></button>)}</div>}
      {files.length > 0 && <div className="drv-files">{files.map((f) => <button key={f.id} type="button" aria-pressed={chosen.has(f.id)} disabled={selecting} onClick={() => toggle(f)}>
        <span className="drv-pic">{f.thumb && <img src={f.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.hidden = true }} />}
          <i aria-hidden="true">{chosen.has(f.id) ? "✓" : ""}</i>{f.seconds !== null && <small>{length(f.seconds)}</small>}</span>
        <span className="drv-name">{f.name}</span></button>)}</div>}
      {loading && <p className="drv-note" role="status">{token ? "Loading…" : "Waiting for Google…"}</p>}
      {token && !loading && !error && !entries.length && <p className="drv-note">{search ? "Nothing matches that." : place.kind === "drives" ? "You have no shared drives." : `No folders or ${one}s here.`}</p>}
      {next && !loading && <button type="button" className="drv-plain" disabled={selecting} onClick={() => void more()}>Show more</button>}
    </div>

    <footer className="drv-foot">
      {chosen.size > 0 && <button type="button" className="drv-plain" disabled={selecting} onClick={() => { setError(""); setChosen(new Map()) }}>Clear</button>}
      <button type="button" className="drv-go" disabled={!chosen.size || selecting} onClick={() => onDone([...chosen.values()])}>{chosen.size ? `Add ${count(chosen.size)}` : `Tap the ${one}s you want`}</button>
    </footer>
  </dialog>
}
