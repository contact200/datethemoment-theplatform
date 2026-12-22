-- automation_due returns fire flag + template + pool for scheduled ticks (applied prod 2026-12-22)
drop function if exists public.automation_due(uuid);
create function public.automation_due(p_id uuid) returns jsonb language plpgsql security definer set search_path=public as $$
declare a reel_automations%rowtype; active boolean;
begin
  select * into a from reel_automations where id=p_id for update;
  if not found or not a.enabled or a.next_run_at is null or a.next_run_at>now() then return jsonb_build_object('fire',false); end if;
  update reel_automations set next_run_at=now()+make_interval(mins=>a.cadence_minutes) where id=p_id;
  select exists(select 1 from reel_automation_runs where automation_id=p_id and status='running' and created_at>now()-interval '2 hours') into active;
  if active then return jsonb_build_object('fire',false,'skipped','active_run'); end if;
  update reel_automations set last_run_at=now() where id=p_id;
  return jsonb_build_object('fire',true,'template',a.template,'automation_id',a.id,'cadence_minutes',a.cadence_minutes,'drive_items_b64',replace(encode(convert_to(a.footage::text,'UTF8'),'base64'),chr(10),''));
end $$;
grant execute on function public.automation_due(uuid) to anon, authenticated, service_role;
