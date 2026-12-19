-- Render batches (Dec 18, 2026): registry of dispatched render batches so a
-- rejected preview can be re-rendered with the same files/template plus the
-- reviewer's feedback. Owners see only their rows; backend service role bypasses RLS.
create table if not exists public.dtm_render_batches (
  batch_id text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source text not null check (source in ('drive','upload')),
  template text not null default 'auto',
  file_ids jsonb not null default '[]'::jsonb,
  feedback text,
  parent_batch_id text,
  status text not null default 'rendering',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dtm_render_batches_user_id_idx on public.dtm_render_batches (user_id);
create index if not exists dtm_render_batches_parent_idx on public.dtm_render_batches (parent_batch_id);
alter table public.dtm_render_batches enable row level security;
drop policy if exists dtm_render_batches_own on public.dtm_render_batches;
create policy dtm_render_batches_own on public.dtm_render_batches for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- Table-level grants (see the direct-upload migration): the browser manages
-- its own rows through RLS, and the render-again function (service_role)
-- inserts the new batch row.
grant select, insert, update, delete on public.dtm_render_batches to authenticated;
grant select, insert, update, delete on public.dtm_render_batches to service_role;
