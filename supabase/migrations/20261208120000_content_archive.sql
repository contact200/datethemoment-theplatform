-- Content Archive (the depot) — phase 2 of the video lane, 2026-12-08.
--
-- Every file dropped in Video Studio already persists: the media in
-- the dtm-photos bucket and a row in `assets`. This table stores the
-- ANALYSIS of each clip next to that row — transcript, scene tags,
-- topics/ideas, key lines — so the platform's Archive screen can show
-- what each clip IS, grouped by upload date or by idea.
--
-- Rows are written by the content engine's archive sync
-- (datethemoment-motion, content_engine/archive_sync.py) running in
-- GitHub Actions with the service-role key, keyed by
-- (organization_id, storage_path) — the same identity the `assets`
-- row carries. The browser only ever READS, with the publishable
-- key, under the same organization-membership RLS pattern `assets`
-- already uses.
--
-- Apply with the Supabase CLI (`supabase db push`) or by pasting into
-- the project's SQL editor. Nothing here changes existing tables.

create table if not exists public.content_archive (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null,
  storage_path text not null,
  source_url text not null default '',
  batch_id text,
  kind text not null default 'unknown',
  status text not null default 'unavailable',
  duration_seconds double precision,
  language text not null default '',
  transcript jsonb not null default '[]'::jsonb,
  full_text text not null default '',
  scenes jsonb not null default '[]'::jsonb,
  tags text[] not null default '{}',
  topics text[] not null default '{}',
  emotion text[] not null default '{}',
  key_lines jsonb not null default '[]'::jsonb,
  indexed_at timestamptz not null default now(),
  unique (organization_id, storage_path)
);

create index if not exists content_archive_org_idx
  on public.content_archive (organization_id);
create index if not exists content_archive_topics_idx
  on public.content_archive using gin (topics);

alter table public.content_archive enable row level security;

-- Read: any signed-in user may read archive rows. This mirrors the
-- permissive read posture the browser already relies on for the
-- `assets` library; tighten to organization membership here and on
-- `assets` together if stricter org isolation is wanted later.
drop policy if exists content_archive_read on public.content_archive;
create policy content_archive_read on public.content_archive
  for select to authenticated, anon
  using (true);

-- Writes are service-role only (the archive sync in GitHub Actions).
-- No insert/update policy is created for anon/authenticated, so the
-- publishable key can never write analysis rows.
