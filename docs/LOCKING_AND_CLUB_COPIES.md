# Locking styles and making club copies

## Lock a style you approve

Renders used to run whatever engine code was newest, so a change to one style could break another. Now a style can be pinned.

1. In the engine repo, tag the exact commit that made the video you approved: `quote-v1`.
2. In Netlify, set `STYLE_LOCKS` to `{"quote":"quote-v1"}` and redeploy.

That style now renders from its tag for new renders, shuffles, and Reject & fix it. Styles not listed keep using the newest code.

- **Improve it:** work on main, render old and new from the same clips, and only when the new one wins tag `quote-v2` and update the setting.
- **Undo:** put the old tag back, or clear `STYLE_LOCKS`.
- **Broken setting:** the render stops with an error. It never falls back to unlocked code.
- **Style names** are the ids in `src/ArchiveDriveCreate.tsx` (TRAVEL is `muse_fast`, Photos 2 Reels is `action_photo`).

Two things must be true in the engine repo:
- `numbered-archive.yml` checks out the version it was started on. If its checkout step has `ref: main`, remove that line, or locks do nothing.
- Anything that starts renders without going through this platform's `engine-dispatch` is not covered. Check the Make scenarios.

## One copy per club

Keep **one codebase** and give each club its own Netlify site and its own Supabase project. Do not fork the code per club: every fix would have to be repeated in each fork.

1. Create a Supabase project and load the database (see the gap below).
2. Create a Netlify site from this repo. Fill in the settings in `.env.example`.
3. Set the club's name with `VITE_BRAND_NAME`.
4. Connect the club's own Make scenarios, Telegram chat and social accounts.
5. Render one reel from the club's footage and approve it before turning on posting.

## Must be fixed before the first club

- **The database cannot be rebuilt from this repo yet.** Tables such as `organizations`, `organization_teams`, `assets`, `captions`, `events`, `schedules` and `photo_carousels` exist only in the live project, as do some storage buckets. Export the live structure (`supabase db dump`, structure only, no data) into a first migration.
- **Clubs must not share one Supabase project.** The migrations in this repo let any signed-in user read and edit every row of `archive_sections`, and delete any file under `archive-previews`.
- **Finished previews are in a public bucket.** Anyone with a link can open them, including footage of minors. Decide whether that is acceptable to each club.
- **Render engine per club.** The engine writes to one Supabase project today. Check how it picks the project before pointing a second site at it.
- **Rights.** Check the Remotion license for selling this, music licensing for commercial posts, and player photo consent.
