-- Needs Analysis verdicts (Dec 21, 2026): the platform's Needs Analysis
-- screen lets a signed-in user reclassify a code-15 section by setting its
-- code to a real code (0-14). Until now archive_sections was select-only
-- for the browser; this grants a narrow update path: the authenticated
-- role may update ONLY the code column, and only to a verdict code.
-- Code 15 can never be set from the browser, and no other column changes.
--
-- Apply with the Supabase CLI (`supabase db push`) or by pasting into the
-- project's SQL editor. Idempotent. Nothing here changes existing rows.

grant update (code) on public.archive_sections to authenticated;

drop policy if exists archive_sections_update on public.archive_sections;
create policy archive_sections_update on public.archive_sections
  for update to authenticated
  using (true)
  with check (code between 0 and 14);
