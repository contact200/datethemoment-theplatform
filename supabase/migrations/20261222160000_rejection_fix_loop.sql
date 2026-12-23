-- Rejection auto-fix loop: reason chips, fix tracking, blocked sections,
-- exact render plans + cached segments for surgical fast fixes.
-- Applied live 2026-12-22 via SQL editor; this file records it.
alter table public.reel_feedback add column if not exists reason_chips text[] not null default '{}', add column if not exists clip_position text, add column if not exists fix_batch_id text, add column if not exists fix_status text, add column if not exists fix_summary text, add column if not exists fix_requested_at timestamptz;
create table if not exists public.blocked_sections (id uuid primary key default gen_random_uuid(), user_id uuid not null, section_id text not null, drive_file_id text, file_name text, batch_id text, template text, reason text, created_at timestamptz not null default now(), unique(user_id, section_id));
create table if not exists public.render_plans (batch_id text not null, slug text not null, user_id uuid, template text, plan jsonb not null default '[]'::jsonb, segments jsonb not null default '[]'::jsonb, parent_batch_id text, fix_summary text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), primary key(batch_id, slug));
alter table public.blocked_sections enable row level security;
alter table public.render_plans enable row level security;
drop policy if exists blocked_own on public.blocked_sections;
create policy blocked_own on public.blocked_sections for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists plans_own on public.render_plans;
create policy plans_own on public.render_plans for select using (auth.uid()=user_id);
grant select, insert, update, delete on public.blocked_sections, public.render_plans to anon, authenticated, service_role;
