# References — taste intake inside the platform

Mati adds references in the platform **References** section (paste any link or
upload image/video, tag Like/Hate, optional note). That library is the
approval method: renders are scored against it before he sees them.

## Storage (exact insert path — UI, daily scrape, and engine all use this)

No new table: the private Supabase Storage bucket **`dtm-uploads`** (existing
authenticated insert/select/delete policies).

- Library JSON: `references/<user_id>/library.json`
- Uploaded files: `references/<user_id>/files/<uuid>.<ext>`

Schema: `{ "version": 1, "references": [ { id, kind: "link"|"image"|"video",
url, storage_path, title, verdict: "like"|"hate", note,
source: "platform"|"daily-scrape"|"seed", organization_id, created_at } ] }`

## Daily scrape / scheduled agent (write without UI)

Server-side with the Supabase **service-role key** (never in browser code):
1. GET  `$SUPABASE_URL/storage/v1/object/dtm-uploads/references/<user_id>/library.json`
2. Append new entries (`source: "daily-scrape"`, dedupe by `url`), keep his
   Like/Hate entries untouched.
3. DELETE that object, then POST the updated JSON to the same path
   (bucket policies allow insert/select/delete, not update — delete+insert).
Headers: `Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY`, `apikey: <same>`.

## Motion engine (read)

Same GET with service-role key; likes steer composition/effects/pacing,
hates are anti-patterns to reject renders against. Seed entry: Behance
football motion graphics search (Like, 2026-12-28).

## Pending approval training + rendering wiring

Seeded/daily-scraped entries land `status: "pending"` with style `tags`.
One tap in References: Approve (`status:"approved"`, verdict like) or
Reject (`status:"rejected"`, verdict hate, excluded). Only approved steer
renders. `src/lib/tasteProfile.ts` derives the profile (approved tag
frequencies = techniques/colors/compositions, rejected tags = avoid,
approved URLs/notes) and Photos 2 Reels passes it as `taste_profile` in
engine dispatch notes; the motion engine weights effect selection by it.
