-- Allow signed-in users to delete past generations and their previews.
-- Mirrors the existing authenticated select policies on these resources.

drop policy if exists "reel_automation_runs delete" on public.reel_automation_runs;
create policy "reel_automation_runs delete"
  on public.reel_automation_runs
  for delete
  to authenticated
  using (true);

grant delete on public.reel_automation_runs to authenticated;

drop policy if exists "dtm archive previews delete" on storage.objects;
create policy "dtm archive previews delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'dtm-socialmedia-video-public'
    and (storage.foldername(name))[1] = 'archive-previews'
  );

-- Storage remove also needs select to find the objects to delete.
drop policy if exists "dtm archive previews select" on storage.objects;
create policy "dtm archive previews select"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'dtm-socialmedia-video-public'
    and (storage.foldername(name))[1] = 'archive-previews'
  );
