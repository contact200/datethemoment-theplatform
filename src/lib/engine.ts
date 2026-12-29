import { supabase, configured } from './supabase'
import { encodeDriveItemsB64, type DriveFootageItem } from './driveFootage'

// Video Studio -> content engine hand-off.
//
// There is exactly ONE trigger: content_engine, in plan mode. Video Studio
// never names a renderer style — the content engine's planner reads the
// dropped content and decides what to create.
//
// Flow:
// 1. Dropped photos AND videos are uploaded to the organization's
//    Supabase storage — same bucket ('dtm-photos'), same 'assets' row
//    the Photo Library already uses, under '<org>/photos/' and
//    '<org>/videos/' — and a signed URL is minted per file.
// 2. The platform POSTs { style: 'content_engine', mode: 'plan',
//    photo_urls, video_urls, batch_id } to the Make webhook below.
//    That Make scenario dispatches the content-engine plan workflow in
//    contact200/datethemoment-motion, which plans from the submitted
//    media only (album-only — no archive supplement).
// 3. Finished renders return through the existing Make Receiver
//    (Supabase + Google Sheet + Telegram review). They do not come back here.
//
// THE ONE MISSING VALUE: the Make webhook URL for the dispatch scenario.
// Set it in the Netlify environment as MAKE_RENDER_WEBHOOK_URL (server-only).
// Everything else is built and ready; without it the send stops with a
// clear message instead of guessing an endpoint.
// Dispatch goes through the same-origin Netlify Function below; the Make webhook URL/API key are server-only env and never reach the browser.
export const engineConnected = true ; export async function dispatchToEngine(payload: Record<string, unknown>): Promise<{ ok: boolean; status: number; error?: string; runId?: number | null }> {   if (!supabase) return { ok: false, status: 401 }; const { data } = await supabase.auth.getSession(); const token = data.session?.access_token; if (!token) return { ok: false, status: 401 }; const res = await fetch('/.netlify/functions/engine-dispatch', {     method: 'POST',     headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },     body: JSON.stringify(payload),   }); if (!res.ok) { const t = await res.text().catch(() => ''); let msg = t; try { msg = JSON.parse(t).error || t; } catch { /* keep raw body */ } return { ok: false, status: res.status, error: String(msg).slice(0, 300) }; } const done = await res.json().catch(() => null) as { run_id?: number | null } | null; return { ok: res.ok, status: res.status, runId: done?.run_id ?? null }; }

// The single trigger. There is no other style Video Studio can send.
export const ENGINE_STYLE = 'content_engine'
export const ENGINE_MODE = 'plan'

// Make accepts at most 20 explicit photo URLs per dispatch
// (see owned-photos.mjs in datethemoment-motion); videos get the
// same per-dispatch cap.
const MAX_PHOTO_URLS = 20
const MAX_VIDEO_URLS = 20
// Signed URLs must outlive queue + render time; 7 days is ample.
const SIGNED_URL_SECONDS = 60 * 60 * 24 * 7

export type EngineFileStage = 'uploading' | 'uploaded' | 'sent' | 'error'

function extensionFor(file: File) {
  if (file.type === 'image/png') return 'png'
  if (file.type === 'image/webp') return 'webp'
  if (file.type === 'image/gif') return 'gif'
  if (file.type === 'video/mp4') return 'mp4'
  if (file.type === 'video/quicktime') return 'mov'
  if (file.type === 'video/webm') return 'webm'
  if (file.type === 'video/x-matroska') return 'mkv'
  // Fall back to the filename's extension when the browser reports a
  // generic or empty MIME type (common for .mov/.heic off iOS).
  const fromName = file.name.split('.').pop()?.toLowerCase() || ''
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'mp4', 'mov', 'webm', 'mkv', 'm4v'].includes(fromName)) return fromName
  return file.type.startsWith('video/') ? 'mp4' : 'jpg'
}

function mediaKind(file: File): 'photo' | 'video' {
  if (file.type.startsWith('video/')) return 'video'
  if (file.type.startsWith('image/')) return 'photo'
  // MIME missing: trust the extension.
  return ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'avi'].includes(extensionFor(file)) ? 'video' : 'photo'
}

// Uploads the given photo and video files to the org library and
// fires the single content_engine plan dispatch. Per-file callbacks
// report 'uploading' as each file goes up, 'uploaded' the moment that
// file is durably stored and its signed URL minted, and 'sent' for
// every file only after the webhook has accepted the whole request —
// the studio's job ends at that confirmed hand-off.
export async function sendToEngine(opts: {
  scope: string
  files: File[]
  driveItems?: DriveFootageItem[]
  onFile: (file: File, stage: EngineFileStage, error?: string) => void
}): Promise<{ photos: number; videos: number; dispatched: boolean; batchId: string }> {

  if (!configured || !supabase) {
    throw new Error('Storage is not configured (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY).')
  }
  const client = supabase
  // Studio scope is "<user id>:<organization id>" (see PlatformApp).
  const orgId = opts.scope.split(':').slice(1).join(':')
  if (!orgId) throw new Error('No organization selected.')

  const batchId = crypto.randomUUID()

  const driveItems = opts.driveItems || []
  const photos = opts.files.filter(f => mediaKind(f) === 'photo').slice(0, MAX_PHOTO_URLS)
  const videos = opts.files.filter(f => mediaKind(f) === 'video').slice(0, MAX_VIDEO_URLS)
  const sendList = [...photos, ...videos]

  async function uploadOne(file: File): Promise<string> {
    const kind = mediaKind(file)
    opts.onFile(file, 'uploading')
    try {
      const path = `${orgId}/${kind === 'video' ? 'videos' : 'photos'}/${crypto.randomUUID()}.${extensionFor(file)}`
      const { error: storageError } = await client.storage.from('dtm-photos').upload(path, file, { contentType: file.type, upsert: false })
      if (storageError) throw storageError
      const { error: saveError } = await client.from('assets').insert({ organization_id: orgId, filename: file.name, storage_path: path })
      if (saveError) throw saveError
      const { data, error: signError } = await client.storage.from('dtm-photos').createSignedUrl(path, SIGNED_URL_SECONDS)
      if (signError || !data?.signedUrl) throw signError || new Error('Could not create a signed URL.')
      opts.onFile(file, 'uploaded')
      return data.signedUrl
    } catch (e) {
      opts.onFile(file, 'error', e instanceof Error ? e.message : String(e))
      throw e
    }
  }

  const photoUrls: string[] = []
  for (const file of photos) photoUrls.push(await uploadOne(file))
  const videoUrls: string[] = []
  for (const file of videos) videoUrls.push(await uploadOne(file))

  const payload = {
    style: ENGINE_STYLE,
    mode: ENGINE_MODE,
    photo_urls: photoUrls.join('|'),
    video_urls: videoUrls.join('|'),
    batch_id: batchId,
    drive_items_b64: encodeDriveItemsB64(driveItems),
  }

  const res = await dispatchToEngine(payload)

  if (!res.ok) throw new Error('Engine webhook answered ' + res.status + '.')

  for (const file of sendList) opts.onFile(file, 'sent')
  return { photos: photoUrls.length, videos: videoUrls.length, dispatched: true, batchId }
}
