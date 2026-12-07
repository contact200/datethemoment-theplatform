import { supabase, configured } from './supabase'

// Video Studio -> cloud render engine hand-off.
//
// Flow (all existing contracts, nothing new invented):
// 1. Dropped photos are uploaded to the organization's Supabase storage —
//    same bucket ('dtm-photos'), same path pattern and same 'assets' row
//    the Photo Library already uses — and a signed URL is minted per file.
// 2. The platform POSTs the exact request JSON the existing gateway accepts
//    ({ style, photo_urls, topic }) to the Make webhook below. That Make
//    scenario dispatches universal-video-request.yml in
//    contact200/datethemoment-motion, whose router validates the style and
//    dispatches the matching renderer.
// 3. Finished renders return through the existing Make Receiver
//    (Supabase + Google Sheet + Telegram review). They do not come back here.
//
// THE ONE MISSING VALUE: the Make webhook URL for the dispatch scenario.
// Set it in the Netlify environment as VITE_MAKE_RENDER_WEBHOOK_URL.
// Everything else is built and ready; without it the send stops with a
// clear message instead of guessing an endpoint.
export const RENDER_WEBHOOK_URL = (import.meta.env.VITE_MAKE_RENDER_WEBHOOK_URL as string | undefined) || ''
export const engineConnected = Boolean(RENDER_WEBHOOK_URL)

// Working styles from the motion repo's universal-video-registry.json
// (styles with no executable template — vlog_style, photo_stack,
// documentary, retro_archive, satisfying_motion — are omitted on purpose).
// acceptsPhotos: the route accepts the gateway's photo_urls field.
// acceptsTopic: the route accepts the gateway's topic field.
export type EngineStyle = { value: string; label: string; acceptsPhotos: boolean; acceptsTopic: boolean }
export const ENGINE_STYLES: EngineStyle[] = [
  { value: 'premium_product_film', label: 'Premium product film', acceptsPhotos: true, acceptsTopic: true },
  { value: 'hormozileads1', label: 'Hormozi leads', acceptsPhotos: true, acceptsTopic: true },
  { value: 'soccer_club_callout', label: 'Soccer club callout', acceptsPhotos: false, acceptsTopic: false },
  { value: 'prompt_claude_motion1', label: 'Prompt Claude motion', acceptsPhotos: false, acceptsTopic: false },
  { value: 'premium_words', label: 'Premium words', acceptsPhotos: false, acceptsTopic: true },
  { value: 'motion_graphic', label: 'Motion graphic', acceptsPhotos: false, acceptsTopic: false },
  { value: 'full_bleed_photo', label: 'Full-bleed photo', acceptsPhotos: false, acceptsTopic: false },
  { value: 'marketing_the_marketing', label: 'Marketing', acceptsPhotos: false, acceptsTopic: false },
  { value: 'mlode_wroble_tutorial', label: 'Mlode Wroble tutorial', acceptsPhotos: false, acceptsTopic: false },
  { value: 'original', label: 'Original motion', acceptsPhotos: false, acceptsTopic: false },
  { value: 'kosowka', label: 'Kosowka', acceptsPhotos: false, acceptsTopic: false },
  { value: 'brzegi', label: 'Brzegi', acceptsPhotos: false, acceptsTopic: false },
  { value: 'personalbrand', label: 'Personal brand', acceptsPhotos: false, acceptsTopic: false },
  { value: 'master_content_studio', label: 'Master content studio', acceptsPhotos: false, acceptsTopic: false },
  { value: 'datethemoment_photo2reel', label: 'Photo2Reel', acceptsPhotos: false, acceptsTopic: false },
  { value: 'theroadtriparchives', label: 'Road trip archives', acceptsPhotos: false, acceptsTopic: true },
]
export const DEFAULT_ENGINE_STYLE = ENGINE_STYLES[0]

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

// Uploads the given image files to the org library and fires the dispatch
// webhook. Per-file callbacks report 'uploading' as each file goes up and
// 'sent' only after the webhook has accepted the whole request — the
// studio's job ends at that confirmed hand-off.
export async function sendToEngine(opts: {
  scope: string
  style: EngineStyle
  topic?: string
  files: File[]
  onFile: (file: File, stage: EngineFileStage, error?: string) => void
}): Promise<{ uploaded: number; dispatched: boolean }> {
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

  const photoUrls: string[] = []
  if (opts.style.acceptsPhotos) {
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
  }

  const payload: Record<string, string> = { style: opts.style.value }
  if (opts.style.acceptsPhotos && photoUrls.length) payload.photo_urls = photoUrls.join('|')
  if (opts.style.acceptsTopic && opts.topic?.trim()) payload.topic = opts.topic.trim()

  const res = await fetch(RENDER_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error('Engine webhook answered ' + res.status + '.')

  if (opts.style.acceptsPhotos) {
    for (const file of opts.files.slice(0, MAX_PHOTO_URLS)) opts.onFile(file, 'sent')
  }
  return { uploaded: photoUrls.length, dispatched: true }
}
