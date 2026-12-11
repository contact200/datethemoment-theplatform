# Video Studio

The signed-in workspace opens to Video Studio. The existing calendar, Brand Presence, Connected Library, Remotion, Caption Studio, and other pages remain available.

## Use it
1. Choose project video/photo files, drag them into the drop zone, or choose footage from Google Drive.
2. Inspection is automatic (no separate Inspect button): adding files inspects them, and Create video inspects first in one click. The browser decodes media, measures dimensions and duration, and samples frames for exposure, detail and visual change. Unreadable files are reported, not silently substituted.
3. Choose objective, pacing, aspect ratio, resolution, source audio/voiceover/silence, crop policy, destination, duration, and optional opening title/caption.
4. Review the selected shots. Choose one to three editions, a first draft date and spacing. Keep the browser tab open during generation.
5. Each successfully encoded file is stored in IndexedDB as a review draft, with a preview, download, caption and editable calendar date. Blue cards appear on the existing monthly calendar. The content calendar date is a planning date, not an automatic publish instruction.

## Technical scope
- Local browser processing only. No input binary leaves the device. The local draft store is keyed by signed-in user and organization, not shared across devices; it is not an encrypted archive. Clearing browser site data may remove drafts. Download important outputs.
- Uses MediaRecorder and Web Audio. Actual codec support depends on the browser. MP4 is preferred if supported; WebM otherwise. Use a compatible recent desktop browser. Browser rendering is real-time; don't switch tabs or close the page while rendering. Device resources and storage quota apply.
- Target resolutions are 1080 or 720 pixels on the short edge (except square). Output is not guaranteed to match source codec or master bitrate. Original audio is passed through a dynamics compressor; a chosen narration file can replace it. No music is automatically licensed or sourced.
- The current planner is deterministic visual heuristics, not Whisper, CLIP or language-model understanding. It does not create spoken captions, invent stories, identify people, or promise unique variations from a single short clip. Insufficient footage may shorten an edit.
- This feature does not call personal archive triggers or use personal Drive assets. Existing Make.com request URLs, input keys, webhook schemas, attachments and workflows are unchanged. Studio drafts are not sent to Make, and no posting happens automatically.

## Cloud renderer follow-up
Use the existing Supabase project and organization membership authorization. Add a private project-scoped upload bucket and job/result records with RLS; use resumable uploads for large files. Dispatch an isolated upload-scoped worker from a trusted server, never expose a GitHub token or Make webhook secret to the browser. Reuse the tested archive analysis, speech timestamps, shot ranking, Hook/Retain/Reward editorial planning, FFmpeg/Remotion renderer and captions, but supply only assets authorized for that job (do not scan the personal archive). Report final results into the calendar and Brand Presence ledger. Preserve the existing Make receiver contract and route only approved output to the correct organization's destination. Verify the exact attachment fields and routing against a test organization before enabling the handoff. No live cloud migration, dispatch credentials, hosting deployment, or callback configuration has been performed by this change.

## Cloud engine hand-off (Video Studio as the trigger)

The Create step also offers **Create video**: Video Studio becomes the
communication device for the existing GitHub render engine in
`contact200/datethemoment-motion` — no new pipeline, no changed Make
contracts.

1. There is exactly one trigger: `content_engine`, in plan mode. Video
   Studio never names a renderer style — the content engine's planner
   reads the dropped content and decides what to create.
2. The inspected photos AND videos are uploaded to the organization's
   Supabase storage — bucket `dtm-photos`, paths
   `<organization id>/photos/<uuid>.<ext>` and
   `<organization id>/videos/<uuid>.<ext>`, plus an `assets` row, exactly
   like the Photo Library — and a 7-day signed URL is minted per file
   (max 20 per kind, the engine's explicit-URL limit). Create video now
   needs at least one photo OR video.
3. The platform POSTs
   `{ "style": "content_engine", "mode": "plan", "photo_urls": "url|url", "video_urls": "url|url", "batch_id": "<uuid>" }`
   to the Make webhook in `VITE_MAKE_RENDER_WEBHOOK_URL`. That Make
   scenario dispatches the content-engine plan workflow in
   datethemoment-motion. Per-file status in the Upload step reads
   Uploading… → Sent to engine. The studio's job ends at that confirmed
   hand-off.
4. Finished renders return through the existing Make Receiver
   (Supabase + Google Sheet + Telegram review), unchanged.

Motion-side note: `owned-photos.mjs` in datethemoment-motion accepts the
platform's signed `dtm-photos` URLs on the explicit `photo_urls` path (in
addition to the CSV allowlist); the default library path is untouched.
That change lives on the motion branch `build/video-studio-trigger` and
must be merged to `main` for the loop to run live.

Configuration: set `VITE_MAKE_RENDER_WEBHOOK_URL` in the Netlify site
environment to the dispatch scenario's Make webhook URL. Until it is set,
Create video stops with a clear "not connected" message. Note the engine's
photo path takes photos in v1 — dropped videos are inspected locally but
are not sent. The first live render also waits on GitHub Actions capacity
(December quota exhausted; resets January 1).

## The Archive (depot) — phase 2

Everything dropped into Video Studio persists — the file in the
`dtm-photos` bucket plus an `assets` row — and the studio's fifth
step, **Archive**, is where it all lives:

- The screen lists every uploaded clip and photo for the
  organization, grouped **By date** (upload day) or **By idea**
  (the topics the content engine extracted from the clip).
- Each clip shows what the engine's analysis recorded for it: scene
  tags (what it shows), topics/ideas, tone, the strongest spoken
  lines with timestamps, and the full transcript behind a tap.
- Analysis rows live in the `content_archive` table (migration:
  `supabase/migrations/20261208120000_content_archive.sql`) and are
  written by the engine's archive sync in GitHub Actions
  (service-role key there only — the browser reads with the
  publishable key and can never write analysis). A clip whose
  analysis has not been synced yet is listed as "Analysis pending";
  it is never hidden and never substituted.
- The archive is built only from this organization's own uploads.
  Nothing scans the personal archive or Drive.

## Acceptance checks
- Upload a short MP4 plus two JPEGs; inspect, choose 9:16 with original sound, render 15 seconds; download and play it.
- Select a narration file; render with the Voiceover option; verify audio is present and original clip audio is absent.
- Render two editions on successive dates, open Calendar, and verify both entries. Change a date, reload, and verify the new date.
- Switch organizations and verify that drafts do not appear under the other organization. Check that canceling a job never creates a false ready draft.
- Confirm existing archive and Make workflows remain unchanged.

## Editorial matchday reel

In Video Studio, choose **Editorial matchday reel** under Preset (Upload or Plan step) for an 8.4s vertical 1080 × 1920 MP4. Upload client photos, inspect them, choose one to three editions, and render. Each edition varies shot order, timing and reveals within the numbered editorial layout, and lands as a review draft in Review & calendar. This preset renders locally in the browser; it does not use the Make engine dispatch.

## Google Drive footage (Video Studio)

- **Choose from Google Drive** (same Google Identity + Picker setup as the ZIP picker, `drive.file` scope) selects photos/videos already in Drive — no ~8 GB upload. The short-lived picker token stays in the click handler and is never stored or sent.
- Only selected IDs + metadata travel: platform `drive_items_b64` (base64url JSON) -> Make scenario 7347480 -> GitHub `universal-video-request-content-engine` -> `content-engine-render`. GitHub pulls the bytes with the existing service-account Drive access and inspects Drive footage in the backend; the browser never downloads it.
- Footage must be in the shared **ALL CONTENT to USE** folder (or otherwise shared with the renderer). Anything else fails with a clear named error in the workflow instead of being silently skipped.
- Standalone audio files are rejected in the picker, in the platform payload, and again from authoritative Drive metadata in GitHub. Audio is used from inside videos only.
- There is no separate **Inspect footage** button: **Create video** automatically inspects local uploads first (awaiting any inspection already running), then continues cloud creation in one click. Adding files still auto-inspects for the local Plan/Editorial flow. Editorial Matchday stays local and requires uploaded files; Drive footage uses Auto.
