-- Direct upload lane (Dec 18, 2026): uploads registry + archive_sections source markers.
-- Uploads live in the private dtm-uploads bucket under <user_id>/uploads/<batch_id>/<file_id>-<name>.
-- The upload-index workflow downloads from that bucket, analyses each file with the
-- proven drive_analyze measurements (normalised scales) and upserts archive_sections
-- rows keyed by the upload file id with source = 'upload'.

-- 1. Uploads registry: one batch row per upload, one row per file.
create table if not exists public.dtm_upload_batches (
  id uuid primary key default gen_random_uuid(),
  batch_id text not null unique,
  user_id uuid,
  template text not null default 'auto',
  status text not null default 'uploading',
  render_dispatched_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dtm_upload_files (
  id text primary key,
  batch_id text not null references public.dtm_upload_batches(batch_id) on delete cascade,
  user_id uuid,
  bucket text not null default 'dtm-uploads',
  storage_path text not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  status text not null default 'uploaded',
  error text,
  indexed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dtm_upload_files_batch_idx on public.dtm_upload_files (batch_id);
create index if not exists dtm_upload_files_status_idx on public.dtm_upload_files (status);

alter table public.dtm_upload_batches enable row level security;
alter table public.dtm_upload_files enable row level security;
-- Authenticated users manage only their own rows. The upload-index workflow runs
-- with the service role, which bypasses RLS, so it can update any batch status.
drop policy if exists dtm_upload_batches_own on public.dtm_upload_batches;
create policy dtm_upload_batches_own on public.dtm_upload_batches for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists dtm_upload_files_own on public.dtm_upload_files;
create policy dtm_upload_files_own on public.dtm_upload_files for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 2. archive_sections: mark where each section came from and where its source file lives.
-- 'drive' rows keep their Drive download path; 'upload' rows are downloaded from Supabase
-- storage by the renderer using storage_bucket / storage_path.
alter table public.archive_sections add column if not exists source text not null default 'drive';
alter table public.archive_sections add column if not exists storage_bucket text;
alter table public.archive_sections add column if not exists storage_path text;
create index if not exists archive_sections_source_idx on public.archive_sections (source);

-- 3. Private uploads bucket + storage policies (authenticated users only; not public).
insert into storage.buckets (id, name, public) values ('dtm-uploads', 'dtm-uploads', false)
  on conflict (id) do nothing;

drop policy if exists dtm_uploads_insert on storage.objects;
create policy dtm_uploads_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'dtm-uploads');
drop policy if exists dtm_uploads_select on storage.objects;
create policy dtm_uploads_select on storage.objects for select to authenticated
  using (bucket_id = 'dtm-uploads');
drop policy if exists dtm_uploads_delete on storage.objects;
create policy dtm_uploads_delete on storage.objects for delete to authenticated
  using (bucket_id = 'dtm-uploads');
-- Table-level grants. PostgreSQL checks the role's table privilege before
-- evaluating RLS, so without these the calls fail with 42501 even when the
-- RLS policy would allow the row. The browser (authenticated) manages its
-- own rows; the GitHub Actions indexer/renderer (service_role) reads and
-- writes these tables and archive_sections.
grant select, insert, update, delete on public.dtm_upload_batches to authenticated;
grant select, insert, update, delete on public.dtm_upload_files to authenticated;
grant select, insert, update, delete on public.dtm_upload_batches to service_role;
grant select, insert, update, delete on public.dtm_upload_files to service_role;
grant select, insert, update, delete on public.archive_sections to service_role;
