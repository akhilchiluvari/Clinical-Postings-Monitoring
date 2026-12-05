-- =============================================================================
-- Server-side functions: geofence test, org-tree walk, policy resolution,
-- retention purge (+ pg_cron schedule).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Geofence rule. Mirrors isSampleInside() in packages/shared/src/geo.ts:
--   inside  <=>  distance(point, boundary) <= min(reading accuracy ?? 0, site margin)
-- where the distance is 0 for a point inside (or on) the polygon. PostGIS measures
-- on the spheroid, the TS code on a local flat projection; they agree to well
-- under a metre at hospital-campus scale.
-- -----------------------------------------------------------------------------
create or replace function public.geo_within_margin(
  p_boundary    extensions.geography,
  p_margin_m    double precision,
  p_position    extensions.geography,
  p_accuracy_m  double precision
)
returns boolean
language sql
immutable
parallel safe
set search_path = public, extensions, pg_temp
as $$
  select extensions.st_dwithin(
    p_boundary,
    p_position,
    greatest(least(coalesce(p_accuracy_m, 0), coalesce(p_margin_m, 0)), 0)
  )
$$;

comment on function public.geo_within_margin(extensions.geography, double precision, extensions.geography, double precision) is
  'True when the position is inside the boundary, forgiving GPS error up to min(accuracy, margin) metres. Mirrors isSampleInside() in packages/shared.';

-- site_contains(site_id, lat, lng, accuracy_m): the same rule against a stored site.
-- Returns null when the site does not exist (or the caller cannot see it).
create or replace function public.site_contains(
  p_site_id     uuid,
  p_lat         double precision,
  p_lng         double precision,
  p_accuracy_m  double precision
)
returns boolean
language sql
stable
set search_path = public, extensions, pg_temp
as $$
  select public.geo_within_margin(
           s.boundary,
           s.accuracy_margin_m::double precision,
           extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
           p_accuracy_m)
    from public.sites s
   where s.id = p_site_id
$$;

comment on function public.site_contains(uuid, double precision, double precision, double precision) is
  'Is (lat, lng) with the given GPS accuracy inside the site? Same rule as isSampleInside() in packages/shared/src/geo.ts.';

-- -----------------------------------------------------------------------------
-- Org tree: a unit and all its ancestors, depth 0 = the unit itself.
-- -----------------------------------------------------------------------------
create or replace function public.org_unit_ancestors(p_org_unit_id uuid)
returns table (org_unit_id uuid, depth integer)
language sql
stable
set search_path = ''
as $$
  with recursive chain (id, parent_id, depth) as (
    select o.id, o.parent_id, 0
      from public.org_units o
     where o.id = p_org_unit_id
    union all
    select p.id, p.parent_id, c.depth + 1
      from public.org_units p
      join chain c on p.id = c.parent_id
     where c.depth < 64  -- belt and braces; cycles are blocked by a trigger
  )
  select chain.id, chain.depth from chain
$$;

-- -----------------------------------------------------------------------------
-- Which policy applies to a student on a posting (D11, "most specific wins"):
--   1. an assignment on the posting itself;
--   2. else one on the posting's hospital;
--   3. else one on the student's batch or the nearest ancestor unit.
-- Within the same level the higher priority wins, then the newest assignment.
-- Only active policies count. Returns null if nothing applies.
-- The summariser snapshots the chosen policy into daily_attendance.policy_snapshot.
-- -----------------------------------------------------------------------------
create or replace function public.effective_policy_id(p_student_id uuid, p_posting_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  with units as (
    select a.org_unit_id, a.depth
      from public.students s
      cross join lateral public.org_unit_ancestors(s.batch_org_unit_id) a
     where s.id = p_student_id
  ),
  posting as (
    select po.id, po.hospital_id from public.postings po where po.id = p_posting_id
  ),
  candidates as (
    select pa.policy_id, 3 as level, 0 as depth, pa.priority, pa.created_at
      from public.policy_assignments pa
      join posting on pa.target_type = 'posting' and pa.posting_id = posting.id
    union all
    select pa.policy_id, 2, 0, pa.priority, pa.created_at
      from public.policy_assignments pa
      join posting on pa.target_type = 'hospital' and pa.hospital_id = posting.hospital_id
    union all
    select pa.policy_id, 1, u.depth, pa.priority, pa.created_at
      from public.policy_assignments pa
      join units u on pa.target_type = 'org_unit' and pa.org_unit_id = u.org_unit_id
  )
  select c.policy_id
    from candidates c
    join public.attendance_policies ap on ap.id = c.policy_id and ap.active
   order by c.level desc, c.depth asc, c.priority desc, c.created_at desc
   limit 1
$$;

-- -----------------------------------------------------------------------------
-- Retention (D12). Deletes raw location samples and geofence events older than
-- retention_settings.raw_location_days, but only for sessions the summariser has
-- already turned into daily_attendance (shift_sessions.summarised_at is set).
-- Returns counts for logging.
-- -----------------------------------------------------------------------------
create or replace function public.purge_raw_evidence()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days     integer;
  v_cutoff   timestamptz;
  v_samples  bigint;
  v_events   bigint;
begin
  select rs.raw_location_days into v_days from public.retention_settings rs where rs.singleton;
  if v_days is null then
    raise exception 'retention_settings row is missing';
  end if;
  v_cutoff := now() - make_interval(days => v_days);

  delete from public.location_samples ls
   using public.shift_sessions s
   where ls.session_id = s.id
     and s.summarised_at is not null
     and ls.recorded_at < v_cutoff;
  get diagnostics v_samples = row_count;

  delete from public.geofence_events ge
   using public.shift_sessions s
   where ge.session_id = s.id
     and s.summarised_at is not null
     and ge.recorded_at < v_cutoff;
  get diagnostics v_events = row_count;

  return jsonb_build_object(
    'cutoff', v_cutoff,
    'location_samples_deleted', v_samples,
    'geofence_events_deleted', v_events);
end;
$$;

revoke execute on function public.purge_raw_evidence() from public, anon, authenticated;

-- Flagged selfie photos past retention. Storage objects cannot be deleted with SQL
-- (Supabase blocks direct deletes on storage.objects), so a scheduled Edge Function
-- (service role) calls this, deletes each object through the Storage API, then sets
-- verification_checks.photo_path = null.
create or replace function public.flagged_photos_due_for_deletion(p_limit integer default 500)
returns table (verification_check_id uuid, photo_path text)
language sql
stable
security definer
set search_path = ''
as $$
  select vc.id, vc.photo_path
    from public.verification_checks vc
    cross join public.retention_settings rs
   where rs.singleton
     and vc.photo_path is not null
     and coalesce(vc.photo_uploaded_at, vc.responded_at, vc.scheduled_at)
           < now() - make_interval(days => rs.flagged_photo_days)
   order by coalesce(vc.photo_uploaded_at, vc.responded_at, vc.scheduled_at)
   limit greatest(p_limit, 0)
$$;

revoke execute on function public.flagged_photos_due_for_deletion(integer) from public, anon, authenticated;
grant execute on function public.flagged_photos_due_for_deletion(integer) to service_role;

-- -----------------------------------------------------------------------------
-- pg_cron. Locally (supabase CLI) this just works. On a hosted project, if the
-- create fails, enable "pg_cron" in Dashboard -> Database -> Extensions and then
-- run the cron.schedule(...) call below once in the SQL editor.
-- -----------------------------------------------------------------------------
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
exception when others then
  raise warning 'pg_cron could not be enabled (%). Enable it in the dashboard, then schedule purge_raw_evidence by hand (see supabase/README.md).', sqlerrm;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- 21:30 UTC = 03:00 IST, outside any plausible shift. Re-running replaces the job of the same name.
    perform cron.schedule('purge-raw-evidence', '30 21 * * *', 'select public.purge_raw_evidence();');
  else
    raise warning 'pg_cron is not enabled; purge-raw-evidence was not scheduled.';
  end if;
end;
$$;
