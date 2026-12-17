-- Reel feedback + automations. Owners see only their rows; backend service role bypasses RLS.
create table if not exists public.reel_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  batch_id text not null, template text not null, video_path text not null,
  rating text check (rating in ('good','bad')), feedback text not null default '',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (user_id, batch_id, template)
);
create table if not exists public.reel_automations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  enabled boolean not null default false, template text not null default 'auto',
  cadence_hours integer not null default 24 check (cadence_hours in (24,48,168)),
  footage jsonb not null default '[]'::jsonb, last_run_at timestamptz, last_batch_id text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.reel_automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references public.reel_automations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  batch_id text not null unique, template text not null, seed bigint,
  source text not null default 'schedule' check (source in ('schedule','manual')),
  status text not null default 'running' check (status in ('running','done','failed','skipped')),
  detail text, created_at timestamptz not null default now(), finished_at timestamptz
);
create table if not exists public.reel_automation_usage (
  automation_id uuid not null references public.reel_automations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  section_id uuid not null references public.archive_sections(id) on delete cascade,
  use_count integer not null default 0, last_used_at timestamptz,
  primary key (automation_id, section_id)
);
alter table public.reel_feedback enable row level security;
alter table public.reel_automations enable row level security;
alter table public.reel_automation_runs enable row level security;
alter table public.reel_automation_usage enable row level security;
drop policy if exists reel_feedback_own on public.reel_feedback;
create policy reel_feedback_own on public.reel_feedback for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists reel_automations_own on public.reel_automations;
create policy reel_automations_own on public.reel_automations for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists reel_automation_runs_own on public.reel_automation_runs;
create policy reel_automation_runs_own on public.reel_automation_runs for select to authenticated using (auth.uid() = user_id);
drop policy if exists reel_automation_usage_own on public.reel_automation_usage;
create policy reel_automation_usage_own on public.reel_automation_usage for select to authenticated using (auth.uid() = user_id);
-- Make.com clock check: returns only true/false, no footage or config leaks.
create or replace function public.automation_due(p_id uuid) returns boolean
language sql security definer set search_path = public stable as $$
  select coalesce((select enabled and jsonb_array_length(footage) > 0 and (last_run_at is null or last_run_at + make_interval(hours => cadence_hours) <= now()) from public.reel_automations where id = p_id), false)
$$;
revoke all on function public.automation_due(uuid) from public;
grant execute on function public.automation_due(uuid) to anon, authenticated;
grant select, insert, update, delete on public.reel_feedback, public.reel_automations to authenticated;
grant select on public.reel_automation_runs, public.reel_automation_usage to authenticated;
grant all on public.reel_feedback, public.reel_automations, public.reel_automation_runs, public.reel_automation_usage to service_role;
