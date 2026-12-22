# Numbered Archive

One Archive screen, live counts by number.

## Rule

Measure first. Every section gets numeric measurements (start, end, duration, speech %, words, speakers, loudness, silence %, black %, blur, sharpness, motion, faces, people, orientation, resolution), then exactly one mutually exclusive code. Rendering pulls sections by number. Standalone audio files are never input; only audio from videos counts. Oversized files are chunked, never skipped.

## Key

| Code | Name | Meaning |
|---:|---|---|
| 0 | Reject | Unusable picture and audio, corrupt, or under 0.4s |
| 1 | Standalone video | Complete talking piece, speech >=50%, >=20 words, usable picture |
| 2 | B-roll only | Usable picture, no/quiet/unusable speech |
| 3 | Audio only | Strong speech, picture unusable/absent; audio over other footage |
| 4 | Conversation | 2+ speakers, speech >=40%, usable picture |
| 5 | Speech fragment | 3-19 words or speech 10-50%, usable picture |
| 6 | Ambient natural sound | Speech <10%, natural sound is the value |
| 7 | Action / highlight | High motion or event peak |
| 8 | Establishing | Wide scene-setting, low motion |
| 9 | Detail / close-up | Close detail insert |
| 10 | Transition / movement | Camera movement dominates, short |
| 11 | Photo / still | Photo or still section |
| 12 | Text / screen | Text/sign/scoreboard/screen dominates |
| 13 | Performance / music | Music/performance dominates |
| 14 | Reaction | Short face reaction |
| 15 | Needs analysis | Not measured enough; never render |

## Precedence

0 reject, then 15 unmeasured, then speech codes 3/4/1/5 by speech numbers and picture usability, then 11 photo, 12 text, 13 music, 14 reaction, 7 action, 9 detail, 8 establishing, 10 transition, 6 ambient, else 2 B-roll. A talking clip stays talking; quiet B-roll only ever serves as B-roll.

## Data

Supabase: archive_code_key, archive_sections, archive_code_counts view (aggregates only in the browser). Legacy sections reclassified 2026-12-14 from content_drive_index as legacy_index_v1 with confidence recorded; audio/visual measurements not present in the legacy index stay null until measured, never invented.


## Needs Analysis fast review

Code 15 sections are reviewed in a YouTube-style tile grid: no measurement readouts, just the video tile, its time range, and a duration badge. Hovering a tile (press and hold on touch) plays a quick-cut overview in the tile itself — the player seeks through six points spread across the segment, about 0.8 seconds each, muted — and the Pass / Fail controls sit on that same hover window. A click or tap still opens the full segment player below the tile. Keyboard: P passes, F fails, arrow keys move between sections. The Reviewed / Left / Total header tracks progress.

**Fail** sets code 0 (Reject) and the section leaves the queue permanently.

**Pass** stamps the row `passed_for_reanalysis = true` with `reanalysis_status = 'queued'`, then the platform calls the `reanalysis-dispatch` Netlify function, which verifies the caller and the stamp and dispatches the `reanalyze-section.yml` workflow in datethemoment-numbered-archive for exactly that one section. The workflow re-measures the segment and force-classifies it: a passed section always gets a definitive code 0–14, never 15 again. If dispatch fails, the stamp is rolled back and the section returns to the queue.

Never back to 15 is enforced in layers: the Needs Analysis query excludes passed rows even if a code were still 15; the analyzer's force-classify mode cannot return 15 (thin metrics fall back to the best-supported definitive code); the re-analysis script refuses to write code 15 for a passed section; and a database trigger (`archive_sections_never_back_to_15`) coerces any finished write that would leave a passed section at 15 to code 2 at low confidence, and restores the pass stamp if a re-index tries to clear it silently.

Sections of 1 second or less never enter the queue: existing code-15 rows that short were deleted by migration `20261221150000_archive_sections_passed_reanalysis.sql`, a check constraint blocks new ones, the analyzer rejects them as code 0, and the queue query filters them out.

Limits: the overview is a client-side seek montage over the Drive stream, not a pre-rendered clip, so the first hover on a section can lag while Drive buffers and seeks; repeat views benefit from browser caching. If a pre-rendered montage clip is ever generated for a section, storing its URL in `overview_url` makes the tile play that clip directly instead.
