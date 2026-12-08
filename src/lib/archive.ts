import { supabase, configured } from './supabase'

// Content Archive (the depot) — read side.
//
// Everything dropped in Video Studio persists: the file in the
// dtm-photos bucket plus an `assets` row. The content engine's
// archive sync (datethemoment-motion, content_engine/archive_sync.py)
// writes the ANALYSIS of each clip into `content_archive`, keyed by
// (organization_id, storage_path). This module joins the two in the
// browser so the Archive screen can show every clip with its
// transcript and ideas — grouped by upload date or by topic.
//
// A clip whose analysis has not been synced yet still appears (from
// its `assets` row) with status 'pending' — the depot shows what
// exists and says plainly what is still missing.

export type ArchiveSegment = { start: number; end: number; text: string }
export type ArchiveScene = { start: number; end: number; tags: string[] }

export type ArchiveClip = {
  storagePath: string
  filename: string
  kind: 'video' | 'photo' | 'audio' | 'unknown'
  uploadedAt: string | null
  status: 'analyzed' | 'precomputed' | 'unavailable' | 'pending'
  durationSeconds: number | null
  language: string
  transcript: ArchiveSegment[]
  fullText: string
  scenes: ArchiveScene[]
  tags: string[]
  topics: string[]
  emotion: string[]
  keyLines: ArchiveSegment[]
  batchId: string | null
}

type AssetRow = {
  filename: string
  storage_path: string
  created_at?: string | null
}

type ArchiveRow = {
  storage_path: string
  batch_id: string | null
  kind: string
  status: string
  duration_seconds: number | null
  language: string
  transcript: ArchiveSegment[]
  full_text: string
  scenes: ArchiveScene[]
  tags: string[]
  topics: string[]
  emotion: string[]
  key_lines: ArchiveSegment[]
}

function kindOf(row: { storage_path: string }, fallback: string): ArchiveClip['kind'] {
  if (fallback === 'video' || fallback === 'photo' || fallback === 'audio') return fallback
  if (row.storage_path.includes('/videos/')) return 'video'
  if (row.storage_path.includes('/photos/')) return 'photo'
  return 'unknown'
}

export async function fetchArchive(scope: string): Promise<ArchiveClip[]> {
  if (!configured || !supabase) {
    throw new Error('Storage is not configured (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY).')
  }
  const client = supabase
  // Studio scope is "<user id>:<organization id>" (see PlatformApp).
  const orgId = scope.split(':').slice(1).join(':')
  if (!orgId) throw new Error('No organization selected.')

  const { data: assets, error: assetsError } = await client
    .from('assets')
    .select('filename, storage_path, created_at')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
  if (assetsError) throw assetsError

  // The archive table may not exist yet (migration not applied) —
  // the depot still lists the clips, all marked pending analysis.
  let archiveRows: ArchiveRow[] = []
  const { data: archive, error: archiveError } = await client
    .from('content_archive')
    .select('storage_path, batch_id, kind, status, duration_seconds, language, transcript, full_text, scenes, tags, topics, emotion, key_lines')
    .eq('organization_id', orgId)
  if (!archiveError && archive) archiveRows = archive as ArchiveRow[]

  const byPath = new Map(archiveRows.map(r => [r.storage_path, r]))
  return (assets as AssetRow[]).map(asset => {
    const row = byPath.get(asset.storage_path)
    if (!row) {
      return {
        storagePath: asset.storage_path,
        filename: asset.filename,
        kind: kindOf(asset, ''),
        uploadedAt: asset.created_at ?? null,
        status: 'pending',
        durationSeconds: null,
        language: '',
        transcript: [],
        fullText: '',
        scenes: [],
        tags: [],
        topics: [],
        emotion: [],
        keyLines: [],
        batchId: null,
      }
    }
    return {
      storagePath: asset.storage_path,
      filename: asset.filename,
      kind: kindOf(asset, row.kind),
      uploadedAt: asset.created_at ?? null,
      status: (row.status === 'analyzed' || row.status === 'precomputed'
        ? row.status : 'unavailable') as ArchiveClip['status'],
      durationSeconds: row.duration_seconds,
      language: row.language || '',
      transcript: row.transcript || [],
      fullText: row.full_text || '',
      scenes: row.scenes || [],
      tags: row.tags || [],
      topics: row.topics || [],
      emotion: row.emotion || [],
      keyLines: row.key_lines || [],
      batchId: row.batch_id,
    }
  })
}

export function groupByDate(clips: ArchiveClip[]): { label: string; clips: ArchiveClip[] }[] {
  const groups = new Map<string, ArchiveClip[]>()
  for (const clip of clips) {
    const label = clip.uploadedAt ? clip.uploadedAt.slice(0, 10) : 'Undated'
    const list = groups.get(label) || []
    list.push(clip)
    groups.set(label, list)
  }
  return [...groups.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([label, list]) => ({ label, clips: list }))
}

export function groupByTopic(clips: ArchiveClip[]): { label: string; clips: ArchiveClip[] }[] {
  const groups = new Map<string, ArchiveClip[]>()
  for (const clip of clips) {
    const topics = clip.topics.length ? clip.topics : ['unclassified']
    for (const topic of topics) {
      const list = groups.get(topic) || []
      list.push(clip)
      groups.set(topic, list)
    }
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([label, list]) => ({ label, clips: list }))
}

export function formatDuration(seconds: number | null): string {
  if (seconds == null || !isFinite(seconds)) return ''
  const total = Math.round(seconds)
  const m = Math.floor(total / 60)
  const s = total % 60
  return m > 0 ? m + 'm ' + String(s).padStart(2, '0') + 's' : s + 's'
}

export function formatStamp(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  return m + ':' + String(s).padStart(2, '0')
}
