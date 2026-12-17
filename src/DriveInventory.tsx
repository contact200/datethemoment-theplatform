import { useState } from 'react'
import { requestDriveAccessToken } from './lib/drivePicker'

const BUSINESS_EMAIL = 'contact@datethemoment.com'
const FOLDER_MIME = 'application/vnd.google-apps.folder'

type DriveFile = {
  id: string
  name: string
  mimeType: string
  size?: string
  md5Checksum?: string
  parents?: string[]
  driveId?: string
  ownedByMe?: boolean
  shared?: boolean
  videoMediaMetadata?: { durationMillis?: string; width?: number; height?: number }
  imageMediaMetadata?: { width?: number; height?: number }
}

type Subtotal = {
  items: number
  folders: number
  files: number
  videos: number
  photos: number
  audio: number
  bytes: number
  videoSeconds: number
  missingDuration: number
}

type FolderRow = { name: string; subtotal: Subtotal }
type FormatRow = { mimeType: string; count: number; bytes: number }
type Quota = { limitBytes: number | null; usageBytes: number | null; usageInDriveBytes: number | null; usageInDriveTrashBytes: number | null }

type Inventory = {
  generatedAt: string
  complete: boolean
  partialReason: string
  pages: number
  accountVerifiedBusiness: boolean
  quota: Quota | null
  totals: Subtotal
  otherFiles: number
  shortcuts: number
  missingSize: number
  missingMd5: number
  ownedByMe: number
  notOwnedByMe: number
  ownershipUnknown: number
  sharedItems: number
  sharedDriveItems: number
  distinctSharedDrives: number
  duplicateGroups: number
  duplicateExtraCopies: number
  duplicateExtraBytes: number
  orientation: { portrait: number; landscape: number; square: number; unknown: number; videoPortrait: number; videoLandscape: number; photoPortrait: number; photoLandscape: number }
  topLevelFolderCount: number
  topLevelFolders: FolderRow[]
  largestFolders: FolderRow[]
  formats: FormatRow[]
  allContentToUse: { found: boolean; folderCount: number; inside: Subtotal; beyond: Subtotal }
}

const emptySubtotal = (): Subtotal => ({ items: 0, folders: 0, files: 0, videos: 0, photos: 0, audio: 0, bytes: 0, videoSeconds: 0, missingDuration: 0 })
const isFolder = (f: DriveFile) => f.mimeType === FOLDER_MIME
const sizeOf = (f: DriveFile) => {
  const n = Number(f.size)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function addFile(s: Subtotal, f: DriveFile) {
  s.items += 1
  s.bytes += sizeOf(f)
  if (isFolder(f)) {
    s.folders += 1
    return
  }
  s.files += 1
  if (f.mimeType.startsWith('video/')) {
    s.videos += 1
    const ms = Number(f.videoMediaMetadata?.durationMillis)
    if (Number.isFinite(ms) && ms > 0) s.videoSeconds += ms / 1000
    else s.missingDuration += 1
  } else if (f.mimeType.startsWith('image/')) s.photos += 1
  else if (f.mimeType.startsWith('audio/')) s.audio += 1
}

function addSubtotal(target: Subtotal, source: Subtotal) {
  target.items += source.items
  target.folders += source.folders
  target.files += source.files
  target.videos += source.videos
  target.photos += source.photos
  target.audio += source.audio
  target.bytes += source.bytes
  target.videoSeconds += source.videoSeconds
  target.missingDuration += source.missingDuration
}

function subtractSubtotal(a: Subtotal, b: Subtotal): Subtotal {
  return {
    items: a.items - b.items,
    folders: a.folders - b.folders,
    files: a.files - b.files,
    videos: a.videos - b.videos,
    photos: a.photos - b.photos,
    audio: a.audio - b.audio,
    bytes: a.bytes - b.bytes,
    videoSeconds: a.videoSeconds - b.videoSeconds,
    missingDuration: a.missingDuration - b.missingDuration,
  }
}

const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US')
const fmtGB = (bytes: number) => `${(bytes / 1e9).toLocaleString('en-US', { maximumFractionDigits: 2 })} GB`
const fmtHours = (seconds: number) => `${(seconds / 3600).toLocaleString('en-US', { maximumFractionDigits: 2 })} h`

function computeInventory(files: DriveFile[], pages: number, complete: boolean, partialReason: string, quota: Quota | null): Inventory {
  const byId = new Map(files.map((f) => [f.id, f]))
  const children = new Map<string, DriveFile[]>()
  for (const f of files) {
    for (const parent of f.parents || []) {
      const list = children.get(parent) || []
      list.push(f)
      children.set(parent, list)
    }
  }
  const memo = new Map<string, Subtotal>()
  const visiting = new Set<string>()
  const statsFor = (f: DriveFile): Subtotal => {
    const cached = memo.get(f.id)
    if (cached) return cached
    if (visiting.has(f.id)) return emptySubtotal()
    visiting.add(f.id)
    const s = emptySubtotal()
    addFile(s, f)
    for (const child of children.get(f.id) || []) addSubtotal(s, statsFor(child))
    visiting.delete(f.id)
    memo.set(f.id, s)
    return s
  }

  const totals = emptySubtotal()
  let otherFiles = 0
  let shortcuts = 0
  let missingSize = 0
  let missingMd5 = 0
  let ownedByMe = 0
  let notOwnedByMe = 0
  let ownershipUnknown = 0
  let sharedItems = 0
  let sharedDriveItems = 0
  const sharedDriveIds = new Set<string>()
  const orientation = { portrait: 0, landscape: 0, square: 0, unknown: 0, videoPortrait: 0, videoLandscape: 0, photoPortrait: 0, photoLandscape: 0 }
  const duplicateMap = new Map<string, { count: number; size: number }>()
  const formatMap = new Map<string, FormatRow>()

  for (const f of files) {
    addFile(totals, f)
    if (f.ownedByMe === true) ownedByMe += 1
    else if (f.ownedByMe === false) notOwnedByMe += 1
    else ownershipUnknown += 1
    if (f.shared) sharedItems += 1
    if (f.driveId) {
      sharedDriveItems += 1
      sharedDriveIds.add(f.driveId)
    }
    const format = formatMap.get(f.mimeType) || { mimeType: f.mimeType, count: 0, bytes: 0 }
    format.count += 1
    format.bytes += sizeOf(f)
    formatMap.set(f.mimeType, format)
    if (isFolder(f)) continue
    if (f.mimeType === 'application/vnd.google-apps.shortcut') shortcuts += 1
    if (!f.mimeType.startsWith('video/') && !f.mimeType.startsWith('image/') && !f.mimeType.startsWith('audio/')) otherFiles += 1
    if (f.size === undefined) missingSize += 1
    if (!f.md5Checksum) missingMd5 += 1
    if (f.md5Checksum && sizeOf(f) > 0) {
      const key = `${f.md5Checksum}|${sizeOf(f)}`
      const group = duplicateMap.get(key) || { count: 0, size: sizeOf(f) }
      group.count += 1
      duplicateMap.set(key, group)
    }
    const isVideo = f.mimeType.startsWith('video/')
    const isPhoto = f.mimeType.startsWith('image/')
    if (isVideo || isPhoto) {
      const width = isVideo ? f.videoMediaMetadata?.width : f.imageMediaMetadata?.width
      const height = isVideo ? f.videoMediaMetadata?.height : f.imageMediaMetadata?.height
      if (!width || !height) orientation.unknown += 1
      else if (height > width) {
        orientation.portrait += 1
        if (isVideo) orientation.videoPortrait += 1
        else orientation.photoPortrait += 1
      } else if (width > height) {
        orientation.landscape += 1
        if (isVideo) orientation.videoLandscape += 1
        else orientation.photoLandscape += 1
      } else orientation.square += 1
    }
  }

  let duplicateGroups = 0
  let duplicateExtraCopies = 0
  let duplicateExtraBytes = 0
  for (const group of duplicateMap.values()) {
    if (group.count > 1) {
      duplicateGroups += 1
      duplicateExtraCopies += group.count - 1
      duplicateExtraBytes += group.size * (group.count - 1)
    }
  }

  const folders = files.filter(isFolder)
  const folderRow = (f: DriveFile): FolderRow => ({ name: f.name, subtotal: statsFor(f) })
  const topLevel = folders.filter((f) => !(f.parents || []).some((parent) => byId.has(parent)))
  const topLevelFolders = topLevel.map(folderRow).sort((a, b) => b.subtotal.bytes - a.subtotal.bytes).slice(0, 15)
  const largestFolders = folders.map(folderRow).sort((a, b) => b.subtotal.bytes - a.subtotal.bytes).slice(0, 10)
  const formats = [...formatMap.values()].sort((a, b) => b.count - a.count).slice(0, 20)

  const allFolders = folders.filter((f) => f.name.trim().toLowerCase() === 'all content to use')
  const insideIds = new Set<string>()
  const stack = [...allFolders]
  while (stack.length) {
    const current = stack.pop() as DriveFile
    if (insideIds.has(current.id)) continue
    insideIds.add(current.id)
    for (const child of children.get(current.id) || []) stack.push(child)
  }
  const inside = emptySubtotal()
  for (const id of insideIds) {
    const f = byId.get(id)
    if (f) addFile(inside, f)
  }

  return {
    generatedAt: new Date().toISOString(),
    complete,
    partialReason,
    pages,
    accountVerifiedBusiness: true,
    quota,
    totals,
    otherFiles,
    shortcuts,
    missingSize,
    missingMd5,
    ownedByMe,
    notOwnedByMe,
    ownershipUnknown,
    sharedItems,
    sharedDriveItems,
    distinctSharedDrives: sharedDriveIds.size,
    duplicateGroups,
    duplicateExtraCopies,
    duplicateExtraBytes,
    orientation,
    topLevelFolderCount: topLevel.length,
    topLevelFolders,
    largestFolders,
    formats,
    allContentToUse: { found: allFolders.length > 0, folderCount: allFolders.length, inside, beyond: subtractSubtotal(totals, inside) },
  }
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: '8px 10px', minWidth: 0 }}>
      <div style={{ fontSize: 11, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '.04em' }}>{label}</div>
      <div style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{value}</div>
    </div>
  )
}

function FolderList({ title, rows }: { title: string; rows: FolderRow[] }) {
  if (!rows.length) return null
  return (
    <div style={{ marginTop: 12 }}>
      <strong>{title}</strong>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
        {rows.map((row, index) => (
          <li key={`${row.name}-${index}`} style={{ overflowWrap: 'anywhere' }}>
            {row.name} — {fmtGB(row.subtotal.bytes)} · {fmtInt(row.subtotal.files)} files · {fmtInt(row.subtotal.videos)} videos · {fmtInt(row.subtotal.photos)} photos · {fmtHours(row.subtotal.videoSeconds)} video
          </li>
        ))}
      </ul>
    </div>
  )
}

function subtotalLine(s: Subtotal) {
  return `${fmtInt(s.items)} items · ${fmtInt(s.folders)} folders · ${fmtInt(s.files)} files · ${fmtInt(s.videos)} videos · ${fmtInt(s.photos)} photos · ${fmtInt(s.audio)} audio · ${fmtGB(s.bytes)} · ${fmtHours(s.videoSeconds)} video (${fmtInt(s.missingDuration)} missing duration)`
}

export default function DriveInventory({ indexedFiles, indexedSections, indexedHours }: { indexedFiles?: number | null; indexedSections?: number; indexedHours?: number }) {
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [account, setAccount] = useState('')
  const [result, setResult] = useState<Inventory | null>(null)

  async function run() {
    setRunning(true)
    setError('')
    setResult(null)
    setAccount('')
    setProgress('Waiting for Google consent…')
    let token = ''
    const files: DriveFile[] = []
    let pages = 0
    let partialReason = ''
    let quota: Quota | null = null
    try {
      token = await requestDriveAccessToken(BUSINESS_EMAIL)
      const headers = { Authorization: `Bearer ${token}` }
      const aboutResponse = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)', { headers })
      if (!aboutResponse.ok) throw new Error(`Drive account check failed (${aboutResponse.status}).`)
      const about = await aboutResponse.json()
      const email = String(about?.user?.emailAddress || '')
      setAccount(email)
      if (email.toLowerCase() !== BUSINESS_EMAIL) {
        throw new Error(`Inventory stopped: Google signed in as ${email || 'an unknown account'}, not ${BUSINESS_EMAIL}. Run it again and choose the business account.`)
      }
      const quotaNumber = (value: unknown) => {
        const n = Number(value)
        return Number.isFinite(n) ? n : null
      }
      quota = {
        limitBytes: quotaNumber(about?.storageQuota?.limit),
        usageBytes: quotaNumber(about?.storageQuota?.usage),
        usageInDriveBytes: quotaNumber(about?.storageQuota?.usageInDrive),
        usageInDriveTrashBytes: quotaNumber(about?.storageQuota?.usageInDriveTrash),
      }
      let pageToken = ''
      do {
        const params = new URLSearchParams({
          q: 'trashed = false',
          pageSize: '1000',
          spaces: 'drive',
          supportsAllDrives: 'true',
          includeItemsFromAllDrives: 'true',
          fields: 'nextPageToken,files(id,name,mimeType,size,md5Checksum,parents,driveId,ownedByMe,shared,videoMediaMetadata(durationMillis,width,height),imageMediaMetadata(width,height))',
        })
        if (pageToken) params.set('pageToken', pageToken)
        const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, { headers })
        if (!response.ok) {
          const text = await response.text()
          let message = text.slice(0, 300)
          try {
            message = JSON.parse(text)?.error?.message || message
          } catch {
            // Keep the plain-text message.
          }
          if (response.status === 429 || /rate.?limit|quota/i.test(text)) {
            partialReason = `Stopped before page ${pages + 1}: Google rate limit (${response.status}) ${message}. Partial inventory below.`
            break
          }
          throw new Error(`Drive files.list failed (${response.status}): ${message}`)
        }
        const data = await response.json()
        files.push(...((data.files || []) as DriveFile[]))
        pages += 1
        pageToken = String(data.nextPageToken || '')
        setProgress(`Page ${fmtInt(pages)} · ${fmtInt(files.length)} items so far…`)
      } while (pageToken)
      setResult(computeInventory(files, pages, !partialReason, partialReason, quota))
      if (partialReason) setError(partialReason)
    } catch (e) {
      if (files.length) {
        const reason = e instanceof Error ? e.message : 'Inventory stopped.'
        setResult(computeInventory(files, pages, false, reason, quota))
      }
      setError(e instanceof Error ? e.message : 'Drive inventory failed.')
    } finally {
      token = ''
      setRunning(false)
      setProgress('')
    }
  }

  function download() {
    if (!result) return
    const payload = {
      ...result,
      indexedComparison: {
        indexedFiles: indexedFiles ?? null,
        indexedSections: indexedSections ?? null,
        indexedHours: indexedHours ?? null,
        driveVideosPlusPhotos: result.totals.videos + result.totals.photos,
        exactOverlapVerified: false,
        note: 'Aggregate comparison only. No indexed Drive IDs were fetched, so exact overlap is unverified.',
      },
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'drive-inventory-aggregates.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  const t = result?.totals
  return (
    <div style={{ marginTop: 16, borderTop: '1px solid #e5e7eb', paddingTop: 12 }}>
      <h3 style={{ margin: '0 0 6px' }}>Entire Drive inventory (read-only)</h3>
      <p style={{ margin: '0 0 10px', color: '#4b5563' }}>
        Business account only ({BUSINESS_EMAIL}). Metadata only for non-trashed items accessible to that account, including shared drives. No downloads, no Drive changes, and nothing is stored or sent to the backend. The Google token stays in browser memory for this run.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" onClick={run} disabled={running} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #111827', background: running ? '#e5e7eb' : '#111827', color: running ? '#111827' : '#fff', cursor: running ? 'wait' : 'pointer' }}>
          {running ? 'Running inventory…' : 'Run Drive inventory'}
        </button>
        {result && (
          <button type="button" onClick={download} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', cursor: 'pointer' }}>
            Download aggregate JSON
          </button>
        )}
        {progress && <span>{progress}</span>}
      </div>
      {account && <p style={{ margin: '8px 0 0' }}>Google account: {account}</p>}
      {error && <p style={{ color: '#b91c1c', margin: '8px 0 0', overflowWrap: 'anywhere' }}>{error}</p>}
      {result && t && (
        <div style={{ marginTop: 12 }}>
          <p style={{ margin: '0 0 10px' }}>
            <strong>{result.complete ? 'Complete inventory' : 'Partial inventory'}</strong> · {fmtInt(result.pages)} pages · {new Date(result.generatedAt).toLocaleString()}
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8 }}>
            <Stat label="Items" value={fmtInt(t.items)} />
            <Stat label="Folders" value={fmtInt(t.folders)} />
            <Stat label="Files" value={fmtInt(t.files)} />
            <Stat label="Videos" value={fmtInt(t.videos)} />
            <Stat label="Photos" value={fmtInt(t.photos)} />
            <Stat label="Videos + photos" value={fmtInt(t.videos + t.photos)} />
            <Stat label="Standalone audio (excluded above)" value={fmtInt(t.audio)} />
            <Stat label="Other files" value={fmtInt(result.otherFiles)} />
            <Stat label="Total size" value={`${fmtGB(t.bytes)} (${fmtInt(t.bytes)} bytes)`} />
            <Stat label="Video duration" value={fmtHours(t.videoSeconds)} />
            <Stat label="Videos missing duration" value={fmtInt(t.missingDuration)} />
            <Stat label="Owned by business" value={fmtInt(result.ownedByMe)} />
            <Stat label="Not owned by business" value={fmtInt(result.notOwnedByMe)} />
            <Stat label="Ownership unknown" value={fmtInt(result.ownershipUnknown)} />
            <Stat label="Shared items" value={fmtInt(result.sharedItems)} />
            <Stat label="Shared-drive items" value={`${fmtInt(result.sharedDriveItems)} in ${fmtInt(result.distinctSharedDrives)} drives`} />
            <Stat label="Duplicate groups (md5+size)" value={fmtInt(result.duplicateGroups)} />
            <Stat label="Duplicate extra copies" value={fmtInt(result.duplicateExtraCopies)} />
            <Stat label="Duplicate extra size" value={fmtGB(result.duplicateExtraBytes)} />
            <Stat label="Portrait video/photo" value={`${fmtInt(result.orientation.portrait)} (${fmtInt(result.orientation.videoPortrait)} video, ${fmtInt(result.orientation.photoPortrait)} photo)`} />
            <Stat label="Landscape video/photo" value={`${fmtInt(result.orientation.landscape)} (${fmtInt(result.orientation.videoLandscape)} video, ${fmtInt(result.orientation.photoLandscape)} photo)`} />
            <Stat label="Square / unknown dimensions" value={`${fmtInt(result.orientation.square)} / ${fmtInt(result.orientation.unknown)}`} />
            <Stat label="Missing size / md5" value={`${fmtInt(result.missingSize)} / ${fmtInt(result.missingMd5)}`} />
            <Stat label="Shortcuts" value={fmtInt(result.shortcuts)} />
            <Stat label="Top-level folders" value={fmtInt(result.topLevelFolderCount)} />
            {result.quota?.usageInDriveBytes != null && <Stat label="Drive quota usage" value={fmtGB(result.quota.usageInDriveBytes)} />}
            {result.quota?.limitBytes != null && <Stat label="Drive quota limit" value={fmtGB(result.quota.limitBytes)} />}
          </div>
          <div style={{ marginTop: 12 }}>
            <strong>ALL CONTENT to USE</strong>
            {result.allContentToUse.found ? (
              <>
                <div>Inside ({fmtInt(result.allContentToUse.folderCount)} matching folder{result.allContentToUse.folderCount === 1 ? '' : 's'}, including the folder itself): {subtotalLine(result.allContentToUse.inside)}</div>
                <div>Beyond it: {subtotalLine(result.allContentToUse.beyond)}</div>
              </>
            ) : (
              <div>No folder named “ALL CONTENT to USE” was found among accessible non-trashed items.</div>
            )}
          </div>
          <div style={{ marginTop: 12 }}>
            <strong>Already indexed comparison (aggregate only)</strong>
            <div>
              Archive aggregate: {indexedFiles != null ? `${fmtInt(indexedFiles)} indexed files` : 'indexed file count unavailable'}
              {indexedSections != null ? ` · ${fmtInt(indexedSections)} sections` : ''}
              {indexedHours != null ? ` · ${fmtHours(indexedHours * 3600)}` : ''}. Drive videos + photos: {fmtInt(t.videos + t.photos)}.
            </div>
            <div style={{ color: '#4b5563' }}>Exact overlap is unverified: no indexed Drive IDs were fetched for this inventory, so the difference is not an exact unindexed count.</div>
          </div>
          <FolderList title="Top-level folders by size (top 15)" rows={result.topLevelFolders} />
          <FolderList title="Largest folders by size (top 10)" rows={result.largestFolders} />
          <div style={{ marginTop: 12 }}>
            <strong>Formats by count (top 20)</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {result.formats.map((format) => (
                <li key={format.mimeType} style={{ overflowWrap: 'anywhere' }}>
                  {format.mimeType} — {fmtInt(format.count)} · {fmtGB(format.bytes)}
                </li>
              ))}
            </ul>
          </div>
          <p style={{ color: '#4b5563', margin: '12px 0 0' }}>
            Limits: only non-trashed items accessible to the business account are visible. Folder subtotals follow parent links; an item with multiple parents can appear in more than one folder subtotal, while headline totals count each listed item once.
          </p>
        </div>
      )}
    </div>
  )
}
