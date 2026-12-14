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
