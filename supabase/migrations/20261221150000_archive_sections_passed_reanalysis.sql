-- Needs Analysis fast review: pass-to-reanalysis stamps, never-back-to-15
-- enforcement, and automatic removal of sections of 1 second or less.
-- Apply before deploying the fast-review UI (its queue query reads the new
-- columns). Idempotent where practical; the tiny-section delete runs once.

alter table public.archive_sections
  add column if not exists passed_for_reanalysis boolean not null default false,
  add column if not exists passed_at timestamptz,
  add column if not exists reanalysis_status text,
  add column if not exists reanalysis_dispatched_at timestamptz,
  add column if not exists overview_url text;

comment on column public.archive_sections.passed_for_reanalysis is
  'True once a reviewer passes the section in Needs Analysis. Passed sections are force-classified and must never return to code 15.';
comment on column public.archive_sections.reanalysis_status is
  'queued | dispatched | done | failed for the pass-to-reanalysis flow.';
comment on column public.archive_sections.overview_url is
  'Optional pre-rendered quick-cut overview clip; when null the UI montages the Drive stream client-side.';

create index if not exists archive_sections_needs_analysis_idx
  on public.archive_sections (code, passed_for_reanalysis)
  where code = 15;

-- Tiny sections (1 second or less) are deleted from the queue outright:
-- never shown, never rendered, never re-entering Needs Analysis.
delete from public.archive_sections
where code = 15 and duration_s <= 1;

-- Going forward, a tiny section can never sit at code 15 again (the
-- analyzer also rejects sections of 1 second or less as code 0).
alter table public.archive_sections
  drop constraint if exists archive_sections_no_tiny_needs_analysis;
alter table public.archive_sections
  add constraint archive_sections_no_tiny_needs_analysis
  check (not (code = 15 and duration_s <= 1));

-- Reviewers may stamp a pass (and roll it back if dispatch fails) in
-- addition to setting a definitive verdict code.
grant update (code, passed_for_reanalysis, passed_at, reanalysis_status, reanalysis_dispatched_at)
  on public.archive_sections to authenticated;
drop policy if exists archive_sections_update on public.archive_sections;
create policy archive_sections_update on public.archive_sections
  for update to authenticated
  using (true)
  with check (
      (code between 0 and 14 and passed_for_reanalysis = false)
      or (code = 15 and passed_for_reanalysis = true and reanalysis_status in ('queued', 'dispatched'))
      or (code = 15 and passed_for_reanalysis = false and reanalysis_status = 'failed')
    );

-- Never back to 15, enforced in the database: once a section is passed,
-- no write may leave it at code 15 as a finished result, and the pass
-- stamp cannot be silently cleared (only an explicit dispatch-failure
-- rollback with status 'failed' un-passes a section). Stamping a pass
-- (status 'queued'/'dispatched', still code 15) passes through; any
-- finished write that would leave a passed section at 15 is coerced to
-- code 2 (B-roll only) at low confidence instead.
create or replace function public.archive_sections_never_back_to_15()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE'
     and old.passed_for_reanalysis
     and not new.passed_for_reanalysis
     and coalesce(new.reanalysis_status, '') <> 'failed' then
    new.passed_for_reanalysis := true;
    new.passed_at := coalesce(new.passed_at, old.passed_at);
  end if;

  if new.passed_for_reanalysis and new.code = 15 then
    if tg_op = 'INSERT'
       or new.reanalysis_status = 'done'
       or (tg_op = 'UPDATE' and old.reanalysis_status = 'done')
       or (tg_op = 'UPDATE' and old.code is distinct from 15) then
      new.code := 2;
      new.confidence := least(coalesce(new.confidence, 0.3), 0.3);
      new.reanalysis_status := 'done';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists archive_sections_never_back_to_15 on public.archive_sections;
create trigger archive_sections_never_back_to_15
before insert or update on public.archive_sections
for each row execute function public.archive_sections_never_back_to_15();
