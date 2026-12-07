import { useEffect, useState } from 'react'

export type StudioDraft = {
  id: string
  scope: string
  title: string
  caption?: string
  date: string
  destination: string
  format: string
  duration: number
  mime: string
  media: Blob
  created: number
}
const SIGNAL = 'dtm-content-studio-change'
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('dtm-content-studio-v1', 1)
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore('drafts', { keyPath: ['scope', 'id'] })
      store.createIndex('scope', 'scope')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('drafts', mode)
      const req = run(tx.objectStore('drafts'))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error || req.error)
      tx.onabort = () => reject(tx.error || Error('Storage transaction interrupted'))
    })
  } finally { db.close() }
}
export async function listStudioDrafts(scope: string): Promise<StudioDraft[]> {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('drafts', 'readonly')
      const req = tx.objectStore('drafts').index('scope').getAll(IDBKeyRange.only(scope))
      tx.oncomplete = () => resolve((req.result as StudioDraft[]).sort((a,b) => a.date.localeCompare(b.date) || b.created-a.created))
      tx.onerror = () => reject(tx.error || req.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}
export async function saveStudioDraft(draft: StudioDraft) {
  await transaction('readwrite', s => s.put(draft))
  window.dispatchEvent(new Event(SIGNAL))
}
export async function removeStudioDraft(scope: string, id: string) {
  await transaction('readwrite', s => s.delete([scope,id]))
  window.dispatchEvent(new Event(SIGNAL))
}
export function useStudioDrafts(scope: string | null) {
  const [state, setState] = useState<{scope: string | null; drafts: StudioDraft[]; error: string}>({scope:null,drafts:[],error:''})
  useEffect(() => {
    let alive = true
    let version = 0
    const load = () => {
      const current = ++version
      if (!scope) { setState({scope:null,drafts:[],error:''}); return }
      void listStudioDrafts(scope).then(drafts => {
        if (alive && current === version) setState({scope,drafts,error:''})
      }).catch(e => {
        if (alive && current === version) setState({scope,drafts:[],error:String(e)})
      })
    }
    load()
    window.addEventListener(SIGNAL, load)
    window.addEventListener('focus', load)
    return () => { alive = false; window.removeEventListener(SIGNAL,load); window.removeEventListener('focus',load) }
  },[scope])
  return state.scope === scope ? state : {scope,drafts:[] as StudioDraft[],error:''}
}
