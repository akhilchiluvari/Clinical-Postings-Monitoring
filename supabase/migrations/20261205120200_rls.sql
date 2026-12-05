-- =============================================================================
-- Row Level Security (D8). Every table in public has RLS enabled; the last block
-- of this file fails the migration if one does not.
--
-- Who is who:
--   * Admin (Placement Officer): a row in public.admins for auth.uid(). Full access,
--     except that the override audit log is read-only and wards.qr_secret is only
--     reachable through admin-only functions.
--   * Student: a row in public.students whose user_id = auth.uid(). Reads only
--     their own personal rows plus shared reference data (org units, hospitals,
--     sites, ward names, shift templates, policies, holidays, exception types).
--     Inserts only their own location samples / geofence events (batched uploads),
--     consents, grievances and exception requests.
--   * anon: nothing.
--
-- Trusted actions are NOT done through these policies. They run in Edge Functions
-- with the service role (which bypasses RLS) after their own checks:
--   account creation, device binding/rebinding, check-in/out (creates and closes
--   shift_sessions using the server clock), scheduling and answering selfie/QR
--   checks (incl. QR verification), flagged-photo upload, and the summariser that
--   writes daily_attendance. Students therefore have no insert/update policy on
--   students, devices, shift_sessions, verification_checks or daily_attendance.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Identity helpers. SECURITY DEFINER so policies can call them without recursing
-- into RLS on admins/students. Wrapped as (select fn()) in policies so Postgres
-- evaluates them once per statement, not once per row.
-- -----------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
$$;

create or replace function public.current_student_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id from public.students s where s.user_id = (select auth.uid())
$$;

-- The caller's batch and every org unit above it (used for batch-level postings/exceptions).
create or replace function public.current_student_org_unit_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(a.org_unit_id), '{}'::uuid[])
    from public.students s
    cross join lateral public.org_unit_ancestors(s.batch_org_unit_id) a
   where s.user_id = (select auth.uid())
$$;
-- These stay executable by every role (policies call them as the querying role);
-- for anon they simply return false / null / '{}'.

-- -----------------------------------------------------------------------------
-- Enable RLS on every table
-- -----------------------------------------------------------------------------
alter table public.admins                   enable row level security;
alter table public.org_units                enable row level security;
alter table public.custom_field_definitions enable row level security;
alter table public.students                 enable row level security;
alter table public.devices                  enable row level security;
alter table public.device_rebind_requests   enable row level security;
alter table public.hospitals                enable row level security;
alter table public.sites                    enable row level security;
alter table public.wards                    enable row level security;
alter table public.shift_templates          enable row level security;
alter table public.postings                 enable row level security;
alter table public.attendance_policies      enable row level security;
alter table public.policy_assignments       enable row level security;
alter table public.holidays                 enable row level security;
alter table public.leaves                   enable row level security;
alter table public.exception_types          enable row level security;
alter table public.exceptions               enable row level security;
alter table public.shift_sessions           enable row level security;
alter table public.location_samples         enable row level security;
alter table public.geofence_events          enable row level security;
alter table public.verification_checks      enable row level security;
alter table public.daily_attendance         enable row level security;
alter table public.attendance_overrides     enable row level security;
alter table public.consent_versions         enable row level security;
alter table public.consents                 enable row level security;
alter table public.grievances               enable row level security;
alter table public.retention_settings       enable row level security;

-- anon never reads or writes application tables (RLS would block it anyway).
-- TRUNCATE ignores RLS, so take it away from API roles too (PostgREST never issues it).
revoke all on all tables in schema public from anon;
revoke truncate on all tables in schema public from authenticated;

-- -----------------------------------------------------------------------------
-- Admin: full access to everything except the audit log and retention settings
-- (handled separately below).
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'admins', 'org_units', 'custom_field_definitions', 'students', 'devices',
    'device_rebind_requests', 'hospitals', 'sites', 'wards', 'shift_templates',
    'postings', 'attendance_policies', 'policy_assignments', 'holidays', 'leaves',
    'exception_types', 'exceptions', 'shift_sessions', 'location_samples',
    'geofence_events', 'verification_checks', 'daily_attendance',
    'consent_versions', 'consents', 'grievances'
  ]
  loop
    execute format(
      'create policy "admin full access" on public.%I for all to authenticated '
      'using ((select public.is_admin())) with check ((select public.is_admin()))',
      t);
  end loop;
end;
$$;

-- Audit log: admins read it; rows are only ever added by the override trigger.
create policy "admin read" on public.attendance_overrides
  for select to authenticated using ((select public.is_admin()));

-- Retention settings: one row; admins may change the numbers but not add/remove the row.
create policy "admin update" on public.retention_settings
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- -----------------------------------------------------------------------------
-- Shared reference data any signed-in user (admin or student) may read.
-- None of it is personal data. wards.qr_secret is hidden by column privileges.
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'org_units', 'hospitals', 'sites', 'wards', 'shift_templates',
    'attendance_policies', 'holidays', 'exception_types', 'retention_settings'
  ]
  loop
    execute format(
      'create policy "signed-in read" on public.%I for select to authenticated using (true)',
      t);
  end loop;
end;
$$;

create policy "signed-in read published" on public.consent_versions
  for select to authenticated using (published_at is not null);

-- -----------------------------------------------------------------------------
-- Student: read own personal rows
-- -----------------------------------------------------------------------------
create policy "student read own" on public.students
  for select to authenticated using (user_id = (select auth.uid()));

do $$
declare
  t text;
begin
  foreach t in array array[
    'devices', 'device_rebind_requests', 'leaves', 'shift_sessions',
    'location_samples', 'geofence_events', 'verification_checks',
    'daily_attendance', 'consents', 'grievances'
  ]
  loop
    execute format(
      'create policy "student read own" on public.%I for select to authenticated '
      'using (student_id = (select public.current_student_id()))',
      t);
  end loop;
end;
$$;

-- Postings and exceptions may target the student directly or their batch (or a unit above it).
create policy "student read own" on public.postings
  for select to authenticated using (
    student_id = (select public.current_student_id())
    or org_unit_id = any ((select public.current_student_org_unit_ids()))
  );

create policy "student read own" on public.exceptions
  for select to authenticated using (
    student_id = (select public.current_student_id())
    or org_unit_id = any ((select public.current_student_org_unit_ids()))
  );

-- -----------------------------------------------------------------------------
-- Student: insert own evidence / consents / grievances / exception requests
-- -----------------------------------------------------------------------------

-- Batched uploads. The before-insert trigger copies student_id from the session and
-- drops off-shift readings, so this check effectively means "the session is mine".
create policy "student insert own" on public.location_samples
  for insert to authenticated
  with check (student_id = (select public.current_student_id()));

create policy "student insert own" on public.geofence_events
  for insert to authenticated
  with check (student_id = (select public.current_student_id()));

create policy "student insert own" on public.consents
  for insert to authenticated
  with check (
    student_id = (select public.current_student_id())
    and withdrawn_at is null
    and exists (
      select 1 from public.consent_versions cv
       where cv.id = consent_version_id and cv.published_at is not null and cv.retired_at is null)
  );

create policy "student insert own" on public.grievances
  for insert to authenticated
  with check (
    student_id = (select public.current_student_id())
    and status = 'open'
    and resolution is null and resolved_by is null and resolved_at is null
  );

-- A request only: the admin decides, and sets any alternate site/boundary.
create policy "student request own" on public.exceptions
  for insert to authenticated
  with check (
    student_id = (select public.current_student_id())
    and org_unit_id is null
    and origin = 'student'
    and status = 'requested'
    and decided_by is null and decided_at is null and decision_note is null
    and alternate_site_id is null and alternate_boundary is null and alternate_accuracy_margin_m is null
    and exists (
      select 1 from public.exception_types et
       where et.id = exception_type_id and et.active and et.student_requestable)
  );

-- Server timestamps on student-written rows, whatever the phone sent.
create or replace function public.student_insert_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.current_student_id() is null then
    return new;  -- admin, service role or migration: trusted
  end if;
  if tg_table_name = 'consents' then
    new.accepted_at := now();
    new.created_at := now();
  elsif tg_table_name = 'grievances' then
    new.created_at := now();
    new.updated_at := now();
  elsif tg_table_name = 'exceptions' then
    new.origin := 'student';
    new.status := 'requested';
    new.requested_by := auth.uid();
    new.created_at := now();
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger consents_student_insert_guard
  before insert on public.consents
  for each row execute function public.student_insert_guard();
create trigger grievances_student_insert_guard
  before insert on public.grievances
  for each row execute function public.student_insert_guard();
create trigger exceptions_student_insert_guard
  before insert on public.exceptions
  for each row execute function public.student_insert_guard();

-- Withdrawing consent (D15). The student has no update policy on consents, so it
-- goes through this function. The check-in Edge Function must refuse to start
-- tracking without an active consent.
create or replace function public.withdraw_consent(p_consent_id uuid, p_reason text default null)
returns public.consents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.consents;
begin
  update public.consents c
     set withdrawn_at = now(),
         withdrawal_reason = p_reason
   where c.id = p_consent_id
     and c.withdrawn_at is null
     and (c.student_id = public.current_student_id() or public.is_admin())
  returning * into v_row;
  if not found then
    raise exception 'consent not found or already withdrawn' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

revoke execute on function public.withdraw_consent(uuid, text) from public, anon;
grant execute on function public.withdraw_consent(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Manual overrides (D11): a reason is mandatory and every change is logged.
-- Admins change a day only through the override_* columns; the computed columns
-- belong to the summariser (service role).
-- -----------------------------------------------------------------------------
create or replace function public.daily_attendance_override_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.is_admin() and (
       new.band_label, new.credit, new.percent_inside, new.inside_seconds, new.outside_seconds,
       new.unknown_seconds, new.suspect_seconds, new.break_seconds, new.excused_seconds,
       new.scheduled_seconds, new.policy_snapshot, new.student_id, new.date)
     is distinct from (
       old.band_label, old.credit, old.percent_inside, old.inside_seconds, old.outside_seconds,
       old.unknown_seconds, old.suspect_seconds, old.break_seconds, old.excused_seconds,
       old.scheduled_seconds, old.policy_snapshot, old.student_id, old.date)
  then
    raise exception 'computed attendance cannot be edited by hand; set override_band_label/override_credit with a reason'
      using errcode = '42501';
  end if;

  if (new.override_band_label, new.override_credit) is distinct from (old.override_band_label, old.override_credit) then
    if auth.uid() is null then
      raise exception 'overrides must be made by a signed-in admin' using errcode = '42501';
    end if;
    if btrim(coalesce(new.override_reason, '')) = '' then
      raise exception 'a reason is required to override attendance' using errcode = '23514';
    end if;
    new.overridden_by := auth.uid();
    new.overridden_at := now();
    insert into public.attendance_overrides
      (daily_attendance_id, student_id, date, admin_id, reason, old_values, new_values)
    values (
      new.id, new.student_id, new.date, auth.uid(), new.override_reason,
      jsonb_build_object(
        'band_label', old.band_label, 'credit', old.credit,
        'override_band_label', old.override_band_label, 'override_credit', old.override_credit,
        'override_reason', old.override_reason),
      jsonb_build_object(
        'band_label', new.band_label, 'credit', new.credit,
        'override_band_label', new.override_band_label, 'override_credit', new.override_credit,
        'override_reason', new.override_reason));
  end if;
  return new;
end;
$$;

create trigger daily_attendance_override_audit
  before update on public.daily_attendance
  for each row execute function public.daily_attendance_override_audit();

-- -----------------------------------------------------------------------------
-- wards.qr_secret: never readable through the API by students (or anyone).
-- Column privileges replace the table-wide grants; clients must name columns
-- (select=id,name,... rather than select=*). service_role keeps full access.
-- -----------------------------------------------------------------------------
revoke select, insert, update on public.wards from authenticated;
grant select (id, site_id, name, qr_period_seconds, qr_secret_rotated_at, active, created_at, updated_at)
  on public.wards to authenticated;
grant insert (site_id, name, qr_period_seconds, active) on public.wards to authenticated;
grant update (site_id, name, qr_period_seconds, active) on public.wards to authenticated;
-- delete stays granted; the "admin full access" policy limits it to admins.

-- Admin-only access to the secret, e.g. to provision the ward's QR display device.
create or replace function public.ward_qr_secret(p_ward_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return (select w.qr_secret from public.wards w where w.id = p_ward_id);
end;
$$;

create or replace function public.rotate_ward_qr_secret(p_ward_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  update public.wards w
     set qr_secret = encode(extensions.gen_random_bytes(32), 'hex'),
         qr_secret_rotated_at = now()
   where w.id = p_ward_id
  returning w.qr_secret into v_secret;
  if v_secret is null then
    raise exception 'ward % not found', p_ward_id using errcode = 'P0002';
  end if;
  return v_secret;
end;
$$;

revoke execute on function public.ward_qr_secret(uuid) from public, anon;
revoke execute on function public.rotate_ward_qr_secret(uuid) from public, anon;
grant execute on function public.ward_qr_secret(uuid) to authenticated;
grant execute on function public.rotate_ward_qr_secret(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Safety net: fail the migration if any table in public lacks RLS
-- (extension-owned tables excluded).
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  for t in
    select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and not c.relrowsecurity
       and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    raise exception 'table public.% has no row level security', t;
  end loop;
end;
$$;
