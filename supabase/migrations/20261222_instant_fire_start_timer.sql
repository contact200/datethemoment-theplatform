-- Instant fire + start timer (applied to production 2026-12-22).
-- Start: UI sets enabled=true, next_run_at=null and fires the first render
-- immediately via Make webhook. When that run finishes, this trigger starts
-- the cadence timer: next_run_at = finished + cadence_minutes.
-- automation_due returns the chosen template text when it claims a tick,
-- or 'none' (paused, not due, waiting on first render, or a run is active).

create or replace function public.automation_due(p_id uuid)
returns text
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
  if not found or not a.enabled or a.next_run_at is null then return 'none'; end if;
  v_interval := make_interval(mins => coalesce(a.cadence_minutes, a.cadence_hours * 60));
  if a.next_run_at > now() then return 'none'; end if;
  select exists (select 1 from public.reel_automation_runs r where r.automation_id = p_id and r.status = 'running' and r.created_at > now() - interval '2 hours') into v_active;
  update public.reel_automations set next_run_at = now() + v_interval, last_run_at = case when v_active then last_run_at else now() end, updated_at = now() where id = p_id;
  if v_active then return 'none'; end if;
  return a.template;
end;
$$;
grant execute on function public.automation_due(uuid) to anon, authenticated, service_role;

create or replace function public.automation_start_timer_on_finish()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('done', 'failed') and (old.status is distinct from new.status) then
    update public.reel_automations
       set next_run_at = now() + make_interval(mins => coalesce(cadence_minutes, cadence_hours * 60)),
           updated_at = now()
     where id = new.automation_id and enabled and next_run_at is null;
  end if;
  return new;
end;
$$;

drop trigger if exists reel_automation_runs_start_timer on public.reel_automation_runs;
create trigger reel_automation_runs_start_timer
  after update of status on public.reel_automation_runs
  for each row execute function public.automation_start_timer_on_finish();
