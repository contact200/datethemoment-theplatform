# Content Studio

The signed-in workspace opens to Content Studio. The existing calendar, Brand Presence, Connected Library, Remotion, Caption Studio, and other pages remain available.

## Use it
1. Choose project video/photo files or drag them into the drop zone.
2. Inspect footage. The browser decodes media, measures dimensions and duration, and samples frames for exposure, detail and visual change. Unreadable files are reported, not silently substituted.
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

## Acceptance checks
- Upload a short MP4 plus two JPEGs; inspect, choose 9:16 with original sound, render 15 seconds; download and play it.
- Select a narration file; render with the Voiceover option; verify audio is present and original clip audio is absent.
- Render two editions on successive dates, open Calendar, and verify both entries. Change a date, reload, and verify the new date.
- Switch organizations and verify that drafts do not appear under the other organization. Check that canceling a job never creates a false ready draft.
- Confirm existing archive and Make workflows remain unchanged.
