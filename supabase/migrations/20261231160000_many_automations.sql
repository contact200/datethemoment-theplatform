-- Several automations per person, each with its own style, footage, timer and
-- on/off switch. Safe to run twice. Keeps every existing row and its state.
alter table public.reel_automations add column if not exists name text;
alter table public.reel_automations add column if not exists archived_at timestamptz;  -- removed on the page; history stays
alter table public.reel_automations drop constraint if exists reel_automations_user_id_key;
create index if not exists reel_automations_user_due on public.reel_automations (user_id, next_run_at) where enabled and archived_at is null;

-- The Make clock calls automation_due(<one automation's id>) every 5 minutes.
-- That id now only says whose automations to check: the one that has waited
-- longest is returned (its own id is in automation_id). If several are due
-- together, the next ones go out on the following ticks. Same output as before.
create or replace function public.automation_due(p_id uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare v_owner uuid; a reel_automations%rowtype; org uuid; em text; few jsonb;
begin
  select user_id into v_owner from reel_automations where id = p_id;
  if v_owner is null then return jsonb_build_object('fire', false); end if;

  -- One that is still rendering skips this turn, without holding up the others.
  update reel_automations t set next_run_at = now() + make_interval(mins => t.cadence_minutes)
   where t.user_id = v_owner and t.enabled and t.archived_at is null and t.next_run_at <= now()
     and exists (select 1 from reel_automation_runs r where r.automation_id = t.id and r.status = 'running' and r.created_at > now() - interval '2 hours');

  select * into a from reel_automations t
   where t.user_id = v_owner and t.enabled and t.archived_at is null and t.next_run_at <= now() and jsonb_array_length(t.footage) > 0
   order by t.next_run_at limit 1 for update skip locked;
  if not found then return jsonb_build_object('fire', false); end if;

  update reel_automations set next_run_at = now() + make_interval(mins => a.cadence_minutes), last_run_at = now() where id = a.id;
  select organization_id into org from organization_members where user_id = a.user_id order by created_at limit 1;
  select email into em from auth.users where id = a.user_id;
  -- The engine reads the whole pool from the row. Only a few travel through
  -- Make and GitHub, so a pool of any size fits.
  select jsonb_agg(x) into few from (select x from jsonb_array_elements(a.footage) x limit 20) q;
  return jsonb_build_object('fire', true, 'template', a.template, 'automation_id', a.id, 'cadence_minutes', a.cadence_minutes,
    'user_id', a.user_id, 'org_id', org, 'requested_by', coalesce(em, ''),
    'drive_items_b64', replace(replace(replace(replace(encode(convert_to(few::text, 'UTF8'), 'base64'), chr(10), ''), '+', '-'), '/', '_'), '=', ''));
end $function$;
grant execute on function public.automation_due(uuid) to anon, authenticated, service_role;
