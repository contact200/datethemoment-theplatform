-- Profile Preview: a public profile, read once, that the page redraws in our styles.
create table public.profile_previews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  created_by uuid not null,
  platform text not null check (platform in ('instagram','tiktok','facebook','youtube')),
  handle text not null check (char_length(handle) between 1 and 100),
  status text not null default 'running' check (status in ('running','done','failed')),
  error text,
  profile jsonb,
  media jsonb,
  created_at timestamptz not null default now()
);
create index profile_previews_org on public.profile_previews (organization_id, created_at desc);
alter table public.profile_previews enable row level security;
create policy "members read previews" on public.profile_previews for select to authenticated using (is_org_member(organization_id));
create policy "members delete previews" on public.profile_previews for delete to authenticated using (is_org_member(organization_id));
-- Only the profile-preview function writes, and only it sees the source links.
revoke all on public.profile_previews from anon, authenticated;
grant select (id, organization_id, platform, handle, status, error, profile, created_at) on public.profile_previews to authenticated;
grant delete on public.profile_previews to authenticated;

-- Settings only server functions can read (row security on, no policies).
-- Needs two rows, never committed: profile_preview_hook (the Make webhook) and
-- profile_preview_key (the key that scenario checks for).
create table public.server_settings (key text primary key, value text not null);
alter table public.server_settings enable row level security;
revoke all on public.server_settings from anon, authenticated;

-- This project gives server functions no table access by default. Only what profile-preview needs.
grant select, insert, update on public.profile_previews to service_role;
grant select on public.server_settings to service_role;
grant select on public.organization_members to service_role;
