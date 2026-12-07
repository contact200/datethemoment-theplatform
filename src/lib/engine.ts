import { supabase, configured } from './supabase'

// Video Studio -> content engine hand-off.
//
// There is exactly ONE trigger: content_engine, in plan mode. Video Studio
// never names a renderer style — the content engine's planner reads the
// dropped content and decides what to create.
//
// Flow:
// 1. Dropped photos are uploaded to the organization's Supabase storage —
//    same bucket ('dtm-photos'), same path pattern and same 'assets' row
//    the Photo Library already uses — and a signed URL is minted per file.
// 2. The platform POSTs { style: 'content_engine', mode: 'plan',
//    photo_urls, batch_id } to the Make webhook below. That Make scenario
//    dispatches the content-engine plan workflow in
//    contact200/datethemoment-motion.
// 3. Finished renders return through the existing Make Receiver
//    (Supabase + Google Sheet + Telegram review). They do not come back here.
//
// THE ONE MISSING VALUE: the Make webhook URL for the dispatch scenario.
// Set it in the Netlify environment as VITE_MAKE_RENDER_WEBHOOK_URL.
// Everything else is built and ready; without it the send stops with a
// clear message instead of guessing an endpoint.
export const RENDER_WEBHOOK_URL = (import.meta.env.VITE_MAKE_RENDER_WEBHOOK_URL as string | undefined) || ''
export const engineConnected = Boolean(RENDER_WEBHOOK_URL)

// The single trigger. There is no other style Video Studio can send.
export const ENGINE_STYLE = 'content_engine'
export const ENGINE_MODE = 'plan'

// Make accepts at most 20 explicit photo URLs per dispatch
// (see owned-photos.mjs in datethemoment-motion).
const MAX_PHOTO_URLS = 20
// Signed URLs must outlive queue + render time; 7 days is ample.
const SIGNED_URL_SECONDS = 60 * 60 * 24 * 7

export type EngineFileStage = 'uploading' | 'sent' | 'error'

function extensionFor(file: File) {
  if (file.type === 'image/png') return 'png'
  if (file.type === 'image/webp') return 'webp'
  if (file.type === 'image/gif') return 'gif'
  return 'jpg'
}

// Uploads the given image files to the org library and fires the single
// content_engine plan dispatch. Per-file callbacks report 'uploading' as
// each file goes up and 'sent' only after the webhook has accepted the
// whole request — the studio's job ends at that confirmed hand-off.
export async function sendToEngine(opts: {
  scope: string
  files: File[]
  onFile: (file: File, stage: EngineFileStage, error?: string) => void
}): Promise<{ uploaded: number; dispatched: boolean; batchId: string }> {
  if (!RENDER_WEBHOOK_URL) {
    throw new Error('Engine not connected yet — the Make dispatch webhook URL is missing (VITE_MAKE_RENDER_WEBHOOK_URL).')
  }
  if (!configured || !supabase) {
    throw new Error('Storage is not configured (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY).')
  }
  const client = supabase
  // Studio scope is "<user id>:<organization id>" (see PlatformApp).
  const orgId = opts.scope.split(':').slice(1).join(':')
  if (!orgId) throw new Error('No organization selected.')

  const batchId = crypto.randomUUID()

  const photoUrls: string[] = []
  for (const file of opts.files.slice(0, MAX_PHOTO_URLS)) {
    opts.onFile(file, 'uploading')
    try {
      const path = `${orgId}/photos/${crypto.randomUUID()}.${extensionFor(file)}`
      const { error: storageError } = await client.storage.from('dtm-photos').upload(path, file, { contentType: file.type, upsert: false })
      if (storageError) throw storageError
      const { error: saveError } = await client.from('assets').insert({ organization_id: orgId, filename: file.name, storage_path: path })
      if (saveError) throw saveError
      const { data, error: signError } = await client.storage.from('dtm-photos').createSignedUrl(path, SIGNED_URL_SECONDS)
      if (signError || !data?.signedUrl) throw signError || new Error('Could not create a signed URL.')
      photoUrls.push(data.signedUrl)
    } catch (e) {
      opts.onFile(file, 'error', e instanceof Error ? e.message : String(e))
      throw e
    }
  }

  const payload = {
    style: ENGINE_STYLE,
    mode: ENGINE_MODE,
    photo_urls: photoUrls.join('|'),
    batch_id: batchId,
  }

  const res = await fetch(RENDER_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error('Engine webhook answered ' + res.status + '.')

  for (const file of opts.files.slice(0, MAX_PHOTO_URLS)) opts.onFile(file, 'sent')
  return { uploaded: photoUrls.length, dispatched: true, batchId }
}
