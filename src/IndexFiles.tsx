import { useEffect, useRef, useState } from "react"
import { indexedStrict, skipFiles, useWaiting, type DriveFileRef } from "./lib/autoIndex"
import type { DriveFootageItem } from "./lib/driveFootage"

const count = (n: number) => `${n} ${n === 1 ? "file" : "files"}`
function FileBox({ title, help, files, verb, onDrop }: { title: string; help: string; files: DriveFileRef[]; verb: string; onDrop: (ids: string[]) => void }) {
  return <div className="auto-wait" role="group" aria-label={title}>
    <div className="auto-wait-head"><strong>{title}</strong>
      {files.length > 1 && <button type="button" className="btn is-quiet" onClick={() => onDrop(files.map((f) => f.id))}>{verb} all {files.length}</button>}</div>
    <p className="auto-when">{help}</p>
    <ul>{files.map((f) => <li key={f.id}><span>{f.name}</span><button type="button" className="btn is-quiet" aria-label={`${verb} ${f.name}`} onClick={() => onDrop([f.id])}>{verb}</button></li>)}</ul>
  </div>
}

// Before starting: chosen clips that would hold the video up.
export function NotIndexed({ footage, onRemove }: { footage: DriveFootageItem[]; onRemove: (ids: string[]) => void }) {
  const [missing, setMissing] = useState<Set<string>>(new Set())
  const checked = useRef(new Set<string>())
  useEffect(() => {
    let live = true
    const clips = footage.filter((f) => f.kind !== "photo").map((f) => f.id)
    // If the lookup fails nothing is listed, so good clips are never offered for removal.
    const look = async (ids: string[]) => {
      if (!ids.length) return
      try {
        const ok = await indexedStrict(ids)
        if (!live) return
        ids.forEach((id) => checked.current.add(id))
        setMissing((old) => { const next = new Set(old); ids.forEach((id) => { if (ok.has(id)) next.delete(id); else next.add(id) }); return next })
      } catch { /* checked again when the video is made */ }
    }
    void look(clips.filter((id) => !checked.current.has(id)))
    const timer = setInterval(() => void look(clips.filter((id) => missing.has(id))), 30000)
    return () => { live = false; clearInterval(timer) }
  }, [footage, missing])
  const files = footage.filter((f) => missing.has(f.id))
  if (!files.length) return null
  return <FileBox title={`${count(files.length)} not indexed yet`} help="Your video waits for these. Remove any you don't need. They stay in your Drive." files={files} verb="Remove" onDrop={onRemove} />
}

// Already waiting: let go of clips without starting over.
export function StillIndexing({ id, note = "" }: { id: string; note?: string }) {
  const files = useWaiting(id)
  if (!files.length) return null
  return <FileBox title={`Waiting on ${count(files.length)}`} help={"Skip any you don't need. The video starts once the rest are ready." + (note && " " + note)} files={files} verb="Skip" onDrop={(ids) => skipFiles(id, ids)} />
}
