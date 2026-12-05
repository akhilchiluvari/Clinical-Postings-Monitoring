-- =============================================================================
-- Private bucket for the few selfie photos we keep: only for flagged checks,
-- small and compressed, deleted after retention_settings.flagged_photo_days (D12).
-- Uploads and deletions go through Edge Functions (service role). Admins may read
-- objects directly (e.g. createSignedUrl from the dashboard). Students get no
-- storage access at all.
-- Guarded so that a missing storage schema or restricted privileges only warn.
-- =============================================================================
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise warning 'storage schema not found; flagged-photos bucket not created';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('flagged-photos', 'flagged-photos', false, 262144, array['image/jpeg', 'image/webp'])
  on conflict (id) do nothing;

  begin
    execute $policy$
      create policy "admin read flagged photos" on storage.objects
        for select to authenticated
        using (bucket_id = 'flagged-photos' and (select public.is_admin()))
    $policy$;
  exception when duplicate_object then
    null;
  when insufficient_privilege then
    raise warning 'could not create storage policy (%); create "admin read flagged photos" in the dashboard', sqlerrm;
  end;
end;
$$;
