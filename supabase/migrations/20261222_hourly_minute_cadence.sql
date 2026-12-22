-- Hourly / set-minute cadence for reel automations (applied to production 2026-12-22).
-- The Make Platform Reel Automation Clock ticks every 5 minutes and calls
-- automation_due(p_id). That function is the claim: it locks the row, checks
-- enabled + next_run_at, advances next_run_at by cadence_minutes, and returns
-- true only for the tick that claimed it. If a generation is still running,
-- the tick is skipped (next_run_at still advances) so runs never pile up or
-- double-fire. Paused automations (enabled = false) never claim.

alter table public.reel_automations add column if not exists cadence_minutes integer;
alter table public.reel_automations add column if not exists next_run_at timestamptz;
update public.reel_automations set cadence_minutes = coalesce(cadence_minutes, cadence_hours * 60);
update public.reel_automations set next_run_at = coalesce(next_run_at, coalesce(last_run_at, created_at) + make_interval(mins => cadence_minutes));
update public.reel_automations set next_run_at = now() + make_interval(mins => cadence_minutes) where next_run_at <= now();
alter table public.reel_automations alter column cadence_minutes set default 1440;
alter table public.reel_automations alter column cadence_minutes set not null;
alter table public.reel_automations drop constraint if exists reel_automations_cadence_hours_check;
alter table public.reel_automations add constraint reel_automations_cadence_hours_check check (cadence_hours between 1 and 168);
alter table public.reel_automations add constraint reel_automations_cadence_minutes_check check (cadence_minutes between 5 and 10080);

create or replace function public.automation_due(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.reel_automations%rowtype;
  v_active boolean;
  v_interval interval;
begin
  select * into a from public.reel_automations where id = p_id for update;
  if not found or not a.enabled then return false; end if;
  v_interval := make_interval(mins => coalesce(a.cadence_minutes, a.cadence_hours * 60));
  if coalesce(a.next_run_at, coalesce(a.last_run_at, a.created_at) + v_interval) > now() then return false; end if;
  select exists (select 1 from public.reel_automation_runs r where r.automation_id = p_id and r.status = 'running' and r.created_at > now() - interval '2 hours') into v_active;
  update public.reel_automations set next_run_at = now() + v_interval, last_run_at = case when v_active then last_run_at else now() end, updated_at = now() where id = p_id;
  return not v_active;
end;
$$;
