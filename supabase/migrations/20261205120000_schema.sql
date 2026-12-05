-- =============================================================================
-- Clinical postings: core schema (configuration model D11 + evidence + results)
--
-- Conventions (D16): timestamps are timestamptz (stored UTC, shown in IST);
-- distances in metres; durations in seconds; coordinates WGS 84 (SRID 4326).
-- Row Level Security for every table is enabled in the *_rls.sql migration.
-- Nothing an admin might want to change is hard-coded here (D2): org units,
-- hospitals, shifts, thresholds and check counts are all rows, not constants.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Extensions. Supabase keeps extensions in the "extensions" schema, so PostGIS
-- types and functions are schema-qualified below.
-- pg_cron is enabled (best effort) in the *_functions.sql migration; on a hosted
-- project it may have to be enabled first in Dashboard -> Database -> Extensions.
-- -----------------------------------------------------------------------------
create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------
-- Small helpers used by constraints and triggers
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Attendance bands: a non-empty JSON array of
--   {"label": text, "min_percent": number 0-100, "credit": number >= 0}
-- Evaluated with CASE so casts only run once the type is known to be a number.
create or replace function public.attendance_bands_valid(p_bands jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_bands is null or jsonb_typeof(p_bands) <> 'array' then false
    when jsonb_array_length(p_bands) = 0 then false
    else not exists (
      select 1
      from jsonb_array_elements(p_bands) as b(band)
      where case
        when jsonb_typeof(b.band) <> 'object' then true
        when jsonb_typeof(b.band -> 'label') is distinct from 'string' then true
        when btrim(b.band ->> 'label') = '' then true
        when jsonb_typeof(b.band -> 'min_percent') is distinct from 'number' then true
        when jsonb_typeof(b.band -> 'credit') is distinct from 'number' then true
        when (b.band ->> 'min_percent')::numeric < 0 or (b.band ->> 'min_percent')::numeric > 100 then true
        when (b.band ->> 'credit')::numeric < 0 then true
        else false
      end
    )
  end
$$;

-- Shift breaks: a JSON array (may be empty) of
--   {"label": text (optional), "start": "HH:MM", "end": "HH:MM"} in the shift's local time.
create or replace function public.shift_breaks_valid(p_breaks jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_breaks is null or jsonb_typeof(p_breaks) <> 'array' then false
    else not exists (
      select 1
      from jsonb_array_elements(p_breaks) as b(brk)
      where case
        when jsonb_typeof(b.brk) <> 'object' then true
        when jsonb_typeof(b.brk -> 'start') is distinct from 'string' then true
        when jsonb_typeof(b.brk -> 'end') is distinct from 'string' then true
        when (b.brk ->> 'start') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then true
        when (b.brk ->> 'end') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then true
        else false
      end
    )
  end
$$;

-- =============================================================================
-- People and organisation
-- =============================================================================

-- Dashboard users. v1 has one role (Placement Officer, D3); the column lets us
-- add more admin roles later without a schema change.
create table public.admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  name        text not null check (btrim(name) <> ''),
  role        text not null default 'placement_officer' check (role in ('placement_officer')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.admins is
  'Dashboard users. public.is_admin() checks auth.uid() against this table. Add the first admin by hand (see supabase/README.md).';

-- Admin-defined organisation tree of any type and depth (D11):
-- university -> college/school -> department -> program -> batch, or anything else.
create table public.org_units (
  id          uuid primary key default gen_random_uuid(),
  parent_id   uuid references public.org_units (id) on delete restrict,
  unit_type   text not null check (btrim(unit_type) <> ''),  -- admin's own label, e.g. 'College', 'Batch'
  name        text not null check (btrim(name) <> ''),
  code        text,
  sort_order  integer not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint org_units_not_own_parent check (parent_id is distinct from id)
);
create unique index org_units_sibling_name_key
  on public.org_units (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create index org_units_parent_id_idx on public.org_units (parent_id);

create or replace function public.org_units_prevent_cycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.parent_id is not null and exists (
    with recursive up (id, parent_id) as (
      select o.id, o.parent_id from public.org_units o where o.id = new.parent_id
      union all
      select o.id, o.parent_id from public.org_units o join up on o.id = up.parent_id
    )
    select 1 from up where up.id = new.id
  ) then
    raise exception 'org unit % cannot be moved under its own descendant', new.id
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger org_units_prevent_cycle
  before insert or update of parent_id on public.org_units
  for each row execute function public.org_units_prevent_cycle();

-- Extra student fields the admin can add without code changes (D14).
create table public.custom_field_definitions (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique check (key ~ '^[a-z][a-z0-9_]{0,62}$'),
  label       text not null check (btrim(label) <> ''),
  field_type  text not null check (field_type in ('text', 'number', 'date', 'boolean', 'select')),
  options     jsonb check (options is null or jsonb_typeof(options) = 'array'),  -- choices for 'select'
  required    boolean not null default false,
  sort_order  integer not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint custom_field_select_has_options check (field_type <> 'select' or options is not null)
);

-- Columns follow templates/student-import-template.xlsx. Anything else goes in
-- custom_fields (validated against custom_field_definitions by the import/dashboard).
create table public.students (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid unique references auth.users (id) on delete set null,  -- null until the account is created (Edge Function)
  roll_no                text not null unique check (roll_no = btrim(roll_no) and roll_no <> ''),
  name                   text not null check (btrim(name) <> ''),
  gender                 text,
  dob                    date not null,  -- used to detect under-18 students who need guardian consent (D15)
  mobile                 text,
  email                  text,
  batch_org_unit_id      uuid not null references public.org_units (id) on delete restrict,
  guardian_name          text,
  guardian_relationship  text,
  guardian_mobile        text,
  custom_fields          jsonb not null default '{}'::jsonb check (jsonb_typeof(custom_fields) = 'object'),
  status                 text not null default 'active'
                           check (status in ('active', 'suspended', 'graduated', 'withdrawn')),
  account_activated_at   timestamptz,  -- first login, when the student set their own password (D14)
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
-- Roll numbers must also be unique ignoring case ("23n81a0501" vs "23N81A0501").
create unique index students_roll_no_ci_key on public.students (lower(roll_no));
create index students_batch_org_unit_id_idx on public.students (batch_org_unit_id);

-- One active device per student (D13 layer 6). Binding happens only in an Edge Function.
create table public.devices (
  id               uuid primary key default gen_random_uuid(),
  student_id       uuid not null references public.students (id) on delete cascade,
  device_key       text not null,  -- stable per-install identifier generated by the app and kept in secure storage
  platform         text not null check (platform in ('android', 'ios')),
  model            text,
  os_version       text,
  app_version      text,
  expo_push_token  text,
  status           text not null default 'active' check (status in ('active', 'revoked', 'replaced')),
  bound_at         timestamptz not null default now(),
  revoked_at       timestamptz,
  last_seen_at     timestamptz,
  created_at       timestamptz not null default now()
);
create unique index devices_one_active_per_student on public.devices (student_id) where status = 'active';
create index devices_device_key_idx on public.devices (device_key);

-- A student on a new phone asks to move their account; the Placement Officer decides (D13, D14).
create table public.device_rebind_requests (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references public.students (id) on delete cascade,
  new_device_key  text not null,
  platform        text not null check (platform in ('android', 'ios')),
  model           text,
  reason          text,
  status          text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'cancelled')),
  requested_at    timestamptz not null default now(),
  decided_by      uuid references auth.users (id) on delete set null,
  decided_at      timestamptz,
  decision_note   text
);
create unique index device_rebind_one_pending on public.device_rebind_requests (student_id) where status = 'requested';

-- =============================================================================
-- Places: hospitals -> sites (boundary) -> wards (QR)
-- =============================================================================

create table public.hospitals (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (btrim(name) <> ''),
  code        text,
  address     text,
  notes       text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index hospitals_name_key on public.hospitals (lower(name));

-- A boundary drawn by the admin on a map, plus the largest GPS error we forgive.
-- See public.site_contains() for the inside/outside rule (mirrors packages/shared geo.ts).
create table public.sites (
  id                 uuid primary key default gen_random_uuid(),
  hospital_id        uuid not null references public.hospitals (id) on delete cascade,
  name               text not null check (btrim(name) <> ''),
  boundary           extensions.geography(Polygon, 4326) not null
                       check (extensions.st_isvalid(boundary::extensions.geometry)),
  accuracy_margin_m  real not null check (accuracy_margin_m >= 0 and accuracy_margin_m <= 1000),
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (hospital_id, name)
);
create index sites_hospital_id_idx on public.sites (hospital_id);
create index sites_boundary_gix on public.sites using gist (boundary);

-- qr_secret seeds the rotating, time-based ward QR (D13 layer 4). Students can
-- never read it: column privileges in the RLS migration hide it, and the server
-- verifies scanned codes in an Edge Function.
create table public.wards (
  id                    uuid primary key default gen_random_uuid(),
  site_id               uuid not null references public.sites (id) on delete cascade,
  name                  text not null check (btrim(name) <> ''),
  qr_secret             text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  qr_period_seconds     integer not null default 30 check (qr_period_seconds between 10 and 3600),
  qr_secret_rotated_at  timestamptz not null default now(),
  active                boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (site_id, name)
);
create index wards_site_id_idx on public.wards (site_id);

-- =============================================================================
-- Schedules: shift templates and postings
-- =============================================================================

create table public.shift_templates (
  id                       uuid primary key default gen_random_uuid(),
  name                     text not null check (btrim(name) <> ''),
  -- Local wall-clock times in `timezone`. end_time <= start_time means the shift ends the next day.
  start_time               time not null,
  end_time                 time not null,
  -- ISO weekdays: 1 = Monday ... 7 = Sunday.
  days_of_week             integer[] not null
                             check (cardinality(days_of_week) > 0 and days_of_week <@ array[1, 2, 3, 4, 5, 6, 7]),
  breaks                   jsonb not null default '[]'::jsonb check (public.shift_breaks_valid(breaks)),
  late_grace_minutes       integer not null default 0 check (late_grace_minutes between 0 and 600),
  -- Check-in/out and tracking may start this long before the shift and run this long after it (D15).
  tracking_margin_minutes  integer not null default 15 check (tracking_margin_minutes between 0 and 180),
  timezone                 text not null default 'Asia/Kolkata',
  active                   boolean not null default true,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint shift_templates_nonzero_length check (start_time <> end_time)
);
create unique index shift_templates_name_key on public.shift_templates (lower(name));

-- A batch (or any org unit, which then covers every student below it) or a single
-- student, posted to a hospital (optionally a specific site/ward) for a date range.
-- When a student has both a personal and an org-unit posting on the same day, the
-- personal posting wins (resolved by the server, not by a constraint).
create table public.postings (
  id                 uuid primary key default gen_random_uuid(),
  org_unit_id        uuid references public.org_units (id) on delete restrict,
  student_id         uuid references public.students (id) on delete cascade,
  hospital_id        uuid not null references public.hospitals (id) on delete restrict,
  site_id            uuid references public.sites (id) on delete restrict,  -- null = any active site of the hospital
  ward_id            uuid references public.wards (id) on delete set null,
  shift_template_id  uuid not null references public.shift_templates (id) on delete restrict,
  start_date         date not null,
  end_date           date not null,
  notes              text,
  created_by         uuid references auth.users (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint postings_one_target check (num_nonnulls(org_unit_id, student_id) = 1),
  constraint postings_date_order check (end_date >= start_date)
);
create index postings_student_dates_idx on public.postings (student_id, start_date, end_date) where student_id is not null;
create index postings_org_unit_dates_idx on public.postings (org_unit_id, start_date, end_date) where org_unit_id is not null;
create index postings_hospital_id_idx on public.postings (hospital_id);

-- Keeps hospital -> site -> ward consistent on a posting.
create or replace function public.postings_check_places()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_site_hospital uuid;
  v_ward_site uuid;
begin
  if new.site_id is not null then
    select s.hospital_id into v_site_hospital from public.sites s where s.id = new.site_id;
    if v_site_hospital is distinct from new.hospital_id then
      raise exception 'site % does not belong to hospital %', new.site_id, new.hospital_id using errcode = '23514';
    end if;
  end if;
  if new.ward_id is not null then
    select w.site_id, s.hospital_id into v_ward_site, v_site_hospital
      from public.wards w join public.sites s on s.id = w.site_id
     where w.id = new.ward_id;
    if v_site_hospital is distinct from new.hospital_id
       or (new.site_id is not null and v_ward_site is distinct from new.site_id) then
      raise exception 'ward % does not belong to the posting''s hospital/site', new.ward_id using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger postings_check_places
  before insert or update of hospital_id, site_id, ward_id on public.postings
  for each row execute function public.postings_check_places();

-- =============================================================================
-- Rules: attendance policies and where they apply
-- =============================================================================

create table public.attendance_policies (
  id                        uuid primary key default gen_random_uuid(),
  name                      text not null check (btrim(name) <> ''),
  description               text,
  -- Ordered bands, e.g. [{"label":"Full day","min_percent":80,"credit":1}, ...].
  -- Same shape as AttendanceBand in packages/shared (snake_case here).
  bands                     jsonb not null check (public.attendance_bands_valid(bands)),
  selfie_checks_per_shift   integer not null check (selfie_checks_per_shift between 0 and 20),
  response_window_minutes   integer not null check (response_window_minutes between 1 and 240),
  qr_required               boolean not null default false,
  -- A reading vouches for the student's whereabouts for at most this long; beyond it time is unknown.
  max_gap_minutes           integer not null check (max_gap_minutes between 1 and 720),
  -- 'absent' = gaps count against the student; 'excluded' = gaps leave the denominator.
  unknown_counts_as         text not null default 'absent' check (unknown_counts_as in ('absent', 'excluded')),
  active                    boolean not null default true,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);
create unique index attendance_policies_name_key on public.attendance_policies (lower(name));

-- Where a policy applies. Resolution (public.effective_policy_id): posting beats
-- hospital beats org unit (nearest unit first); priority breaks ties at the same level.
create table public.policy_assignments (
  id           uuid primary key default gen_random_uuid(),
  policy_id    uuid not null references public.attendance_policies (id) on delete cascade,
  target_type  text not null check (target_type in ('org_unit', 'hospital', 'posting')),
  org_unit_id  uuid references public.org_units (id) on delete cascade,
  hospital_id  uuid references public.hospitals (id) on delete cascade,
  posting_id   uuid references public.postings (id) on delete cascade,
  priority     integer not null default 0,
  created_at   timestamptz not null default now(),
  constraint policy_assignments_target_matches check (
       (target_type = 'org_unit' and org_unit_id is not null and hospital_id is null and posting_id is null)
    or (target_type = 'hospital' and hospital_id is not null and org_unit_id is null and posting_id is null)
    or (target_type = 'posting'  and posting_id  is not null and org_unit_id is null and hospital_id is null)
  )
);
create index policy_assignments_org_unit_idx on public.policy_assignments (org_unit_id) where org_unit_id is not null;
create index policy_assignments_hospital_idx on public.policy_assignments (hospital_id) where hospital_id is not null;
create index policy_assignments_posting_idx on public.policy_assignments (posting_id) where posting_id is not null;
create index policy_assignments_policy_idx on public.policy_assignments (policy_id);

-- =============================================================================
-- Calendar: holidays, leave, exceptions
-- =============================================================================

create table public.holidays (
  id           uuid primary key default gen_random_uuid(),
  date         date not null,
  name         text not null check (btrim(name) <> ''),
  scope        text not null check (scope in ('global', 'org_unit', 'hospital')),
  org_unit_id  uuid references public.org_units (id) on delete cascade,
  hospital_id  uuid references public.hospitals (id) on delete cascade,
  created_at   timestamptz not null default now(),
  constraint holidays_scope_matches check (
       (scope = 'global'   and org_unit_id is null     and hospital_id is null)
    or (scope = 'org_unit' and org_unit_id is not null and hospital_id is null)
    or (scope = 'hospital' and hospital_id is not null and org_unit_id is null)
  )
);
create index holidays_date_idx on public.holidays (date);

create table public.leaves (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.students (id) on delete cascade,
  start_date   date not null,
  end_date     date not null,
  leave_type   text,  -- free text for now; admin's own wording
  reason       text,
  status       text not null default 'approved' check (status in ('approved', 'cancelled')),
  approved_by  uuid references auth.users (id) on delete set null default auth.uid(),
  approved_at  timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  constraint leaves_date_order check (end_date >= start_date)
);
create index leaves_student_dates_idx on public.leaves (student_id, start_date, end_date);

-- Admin-defined kinds of off-site duty or anything unusual (D11, F1).
create table public.exception_types (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null check (btrim(name) <> ''),
  description             text,
  alternate_site_allowed  boolean not null default false,  -- tracking follows an alternate boundary
  counts_as_excused       boolean not null default false,  -- the time is excused (out of numerator and denominator)
  student_requestable     boolean not null default true,
  active                  boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create unique index exception_types_name_key on public.exception_types (lower(name));

create table public.exceptions (
  id                           uuid primary key default gen_random_uuid(),
  exception_type_id            uuid not null references public.exception_types (id) on delete restrict,
  student_id                   uuid references public.students (id) on delete cascade,
  org_unit_id                  uuid references public.org_units (id) on delete cascade,  -- a whole batch (or any unit)
  starts_at                    timestamptz not null,
  ends_at                      timestamptz not null,
  -- Optional alternate place: an existing site, or an ad-hoc boundary drawn by the admin.
  alternate_site_id            uuid references public.sites (id) on delete set null,
  alternate_boundary           extensions.geography(Polygon, 4326)
                                 check (alternate_boundary is null or extensions.st_isvalid(alternate_boundary::extensions.geometry)),
  alternate_accuracy_margin_m  real check (alternate_accuracy_margin_m is null or alternate_accuracy_margin_m between 0 and 1000),
  origin                       text not null default 'admin' check (origin in ('admin', 'student')),
  status                       text not null default 'requested'
                                 check (status in ('requested', 'approved', 'rejected', 'cancelled')),
  reason                       text not null check (btrim(reason) <> ''),
  requested_by                 uuid references auth.users (id) on delete set null default auth.uid(),
  decided_by                   uuid references auth.users (id) on delete set null,
  decided_at                   timestamptz,
  decision_note                text,
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now(),
  constraint exceptions_one_target check (num_nonnulls(student_id, org_unit_id) = 1),
  constraint exceptions_time_order check (ends_at > starts_at),
  constraint exceptions_one_alternate check (num_nonnulls(alternate_site_id, alternate_boundary) <= 1),
  constraint exceptions_boundary_has_margin check (alternate_boundary is null or alternate_accuracy_margin_m is not null)
);
create index exceptions_student_time_idx on public.exceptions (student_id, starts_at) where student_id is not null;
create index exceptions_org_unit_time_idx on public.exceptions (org_unit_id, starts_at) where org_unit_id is not null;
create index exceptions_pending_idx on public.exceptions (created_at) where status = 'requested';

-- =============================================================================
-- Evidence (raw, retention-limited) — written by Edge Functions or, for location
-- samples and geofence events, uploaded in batches by the app (D12).
-- =============================================================================

-- Created only by the check-in Edge Function (service role), which validates time
-- (server clock), place and device. Students never insert here directly.
create table public.shift_sessions (
  id                     uuid primary key default gen_random_uuid(),
  student_id             uuid not null references public.students (id) on delete restrict,
  posting_id             uuid not null references public.postings (id) on delete restrict,
  device_id              uuid references public.devices (id) on delete set null,
  site_id                uuid references public.sites (id) on delete set null,  -- site checked in at
  exception_id           uuid references public.exceptions (id) on delete set null,
  shift_date             date not null,  -- local date the shift starts on
  scheduled_start        timestamptz not null,
  scheduled_end          timestamptz not null,
  -- Location is accepted only inside [tracking_from, tracking_until] and never after check-out (D15).
  tracking_from          timestamptz not null,
  tracking_until         timestamptz not null,
  check_in_at            timestamptz not null default now(),  -- server time
  check_in_position      extensions.geography(Point, 4326),
  check_in_accuracy_m    real check (check_in_accuracy_m is null or check_in_accuracy_m >= 0),
  check_in_mocked        boolean not null default false,
  client_check_in_at     timestamptz,  -- phone clock, diagnostics only
  check_out_at           timestamptz,  -- server time
  check_out_position     extensions.geography(Point, 4326),
  check_out_accuracy_m   real check (check_out_accuracy_m is null or check_out_accuracy_m >= 0),
  check_out_mocked       boolean,
  check_out_reason       text check (check_out_reason in ('student', 'shift_end', 'admin', 'timeout')),
  summarised_at          timestamptz,  -- set by the summariser; raw samples may be purged after this
  created_at             timestamptz not null default now(),
  constraint shift_sessions_schedule_order check (scheduled_end > scheduled_start),
  constraint shift_sessions_tracking_covers_shift check (tracking_from <= scheduled_start and tracking_until >= scheduled_end),
  constraint shift_sessions_checkout_after_checkin check (check_out_at is null or check_out_at >= check_in_at)
);
create unique index shift_sessions_one_open_per_student on public.shift_sessions (student_id) where check_out_at is null;
create index shift_sessions_student_date_idx on public.shift_sessions (student_id, shift_date);
create index shift_sessions_date_idx on public.shift_sessions (shift_date);
create index shift_sessions_posting_idx on public.shift_sessions (posting_id);
create index shift_sessions_unsummarised_idx on public.shift_sessions (shift_date) where summarised_at is null;

-- Sparse samples during the shift (every few minutes), uploaded in batches.
create table public.location_samples (
  id           bigint generated always as identity primary key,
  session_id   uuid not null references public.shift_sessions (id) on delete cascade,
  student_id   uuid not null references public.students (id) on delete cascade,  -- copied from the session by trigger
  recorded_at  timestamptz not null,  -- when the phone took the fix
  received_at  timestamptz not null default now(),  -- server time, set by trigger
  position     extensions.geography(Point, 4326) not null,
  accuracy_m   real check (accuracy_m is null or accuracy_m >= 0),
  mocked       boolean not null default false,
  -- Re-uploads after an offline period are de-duplicated (insert ... on conflict do nothing).
  constraint location_samples_session_time_key unique (session_id, recorded_at)
);
-- BRIN is tiny and good enough for the nightly retention purge by time.
create index location_samples_recorded_at_brin on public.location_samples using brin (recorded_at);
create index location_samples_student_idx on public.location_samples (student_id, recorded_at);

-- OS geofence enter/exit transitions reported by the app.
create table public.geofence_events (
  id           bigint generated always as identity primary key,
  session_id   uuid not null references public.shift_sessions (id) on delete cascade,
  student_id   uuid not null references public.students (id) on delete cascade,  -- copied from the session by trigger
  site_id      uuid references public.sites (id) on delete set null,
  event_type   text not null check (event_type in ('enter', 'exit')),
  recorded_at  timestamptz not null,
  received_at  timestamptz not null default now(),
  position     extensions.geography(Point, 4326),
  accuracy_m   real check (accuracy_m is null or accuracy_m >= 0),
  mocked       boolean not null default false,
  constraint geofence_events_dedupe_key unique (session_id, event_type, recorded_at)
);
create index geofence_events_recorded_at_brin on public.geofence_events using brin (recorded_at);
create index geofence_events_student_idx on public.geofence_events (student_id, recorded_at);

-- Fills student_id and received_at from the server side, and silently drops any
-- reading outside the session's tracking window or after check-out (D15), so a
-- batched upload never stores off-shift location. SECURITY DEFINER so it can read
-- the session; RLS then rejects the row if the session is not the caller's.
create or replace function public.evidence_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student_id uuid;
  v_from timestamptz;
  v_until timestamptz;
begin
  select s.student_id, s.tracking_from, least(s.tracking_until, s.check_out_at)
    into v_student_id, v_from, v_until
    from public.shift_sessions s
   where s.id = new.session_id;
  if v_student_id is null then
    raise exception 'unknown shift session %', new.session_id using errcode = '23503';
  end if;
  new.student_id := v_student_id;
  new.received_at := now();
  if new.recorded_at < v_from or new.recorded_at > v_until then
    return null;  -- outside the shift window: never stored
  end if;
  return new;
end;
$$;

create trigger location_samples_before_insert
  before insert on public.location_samples
  for each row execute function public.evidence_before_insert();

create trigger geofence_events_before_insert
  before insert on public.geofence_events
  for each row execute function public.evidence_before_insert();

-- Random selfie / QR checks (D13 layers 3-4). Rows are created by the server when
-- it schedules checks, and answered through an Edge Function that stamps
-- responded_at with server time and verifies the QR. Face matching runs on the
-- phone; only the score is stored. A photo is kept only for flagged checks (D12).
create table public.verification_checks (
  id                   uuid primary key default gen_random_uuid(),
  session_id           uuid not null references public.shift_sessions (id) on delete cascade,
  student_id           uuid not null references public.students (id) on delete cascade,
  kind                 text not null check (kind in ('selfie', 'qr', 'selfie_qr')),
  scheduled_at         timestamptz not null,
  expires_at           timestamptz not null,  -- scheduled_at + the policy's response window
  responded_at         timestamptz,  -- server time
  client_responded_at  timestamptz,  -- phone clock, diagnostics only
  face_match_score     real check (face_match_score is null or face_match_score between 0 and 1),
  liveness_passed      boolean,
  qr_valid             boolean,  -- set by the server after verifying the rotating code
  ward_id              uuid references public.wards (id) on delete set null,
  position             extensions.geography(Point, 4326),
  accuracy_m           real check (accuracy_m is null or accuracy_m >= 0),
  mocked               boolean,
  outcome              text not null default 'pending'
                         check (outcome in ('pending', 'passed', 'failed', 'missed', 'excused')),
  flagged              boolean not null default false,
  flag_reasons         text[] not null default '{}',
  photo_path           text,  -- object path in the private 'flagged-photos' bucket; null by default (D12)
  photo_uploaded_at    timestamptz,
  created_at           timestamptz not null default now(),
  constraint verification_checks_window check (expires_at > scheduled_at),
  constraint verification_checks_photo_only_if_flagged check (photo_path is null or flagged)
);
create index verification_checks_session_idx on public.verification_checks (session_id, scheduled_at);
create index verification_checks_student_idx on public.verification_checks (student_id, scheduled_at);
create index verification_checks_flagged_idx on public.verification_checks (scheduled_at) where flagged;
create index verification_checks_photo_idx on public.verification_checks (photo_uploaded_at) where photo_path is not null;

-- =============================================================================
-- Results: one row per student per day. Dashboards and reports read only this (D12).
-- =============================================================================

create table public.daily_attendance (
  id                   uuid primary key default gen_random_uuid(),
  student_id           uuid not null references public.students (id) on delete restrict,
  date                 date not null,
  posting_id           uuid references public.postings (id) on delete set null,
  day_status           text not null default 'scheduled'
                         check (day_status in ('scheduled', 'holiday', 'leave', 'excused', 'not_scheduled')),
  -- Durations in seconds, as computed on the server from raw evidence (D10).
  scheduled_seconds    integer not null default 0 check (scheduled_seconds >= 0),
  inside_seconds       integer not null default 0 check (inside_seconds >= 0),
  outside_seconds      integer not null default 0 check (outside_seconds >= 0),
  unknown_seconds      integer not null default 0 check (unknown_seconds >= 0),
  suspect_seconds      integer not null default 0 check (suspect_seconds >= 0),  -- mock-location time, never inside
  break_seconds        integer not null default 0 check (break_seconds >= 0),
  excused_seconds      integer not null default 0 check (excused_seconds >= 0),
  longest_gap_seconds  integer check (longest_gap_seconds is null or longest_gap_seconds >= 0),
  percent_inside       numeric(5, 2) check (percent_inside is null or percent_inside between 0 and 100),
  checks_scheduled     integer not null default 0,
  checks_passed        integer not null default 0,
  checks_failed        integer not null default 0,
  checks_missed        integer not null default 0,
  band_label           text,
  credit               numeric(4, 2) check (credit is null or credit >= 0),
  flags                text[] not null default '{}',
  review_status        text not null default 'none' check (review_status in ('none', 'pending', 'resolved')),
  policy_id            uuid references public.attendance_policies (id) on delete set null,
  policy_snapshot      jsonb not null,  -- the policy exactly as used for this day (D11)
  engine_version       text,  -- version of the summariser code that produced the row
  computed_at          timestamptz not null default now(),
  -- Manual override (D11). Changing these writes attendance_overrides (see RLS migration).
  override_band_label  text,
  override_credit      numeric(4, 2) check (override_credit is null or override_credit >= 0),
  override_reason      text,
  overridden_by        uuid references auth.users (id) on delete set null,
  overridden_at        timestamptz,
  final_band_label     text generated always as (coalesce(override_band_label, band_label)) stored,
  final_credit         numeric(4, 2) generated always as (coalesce(override_credit, credit)) stored,
  constraint daily_attendance_student_date_key unique (student_id, date),
  constraint daily_attendance_override_has_reason check (
    (override_band_label is null and override_credit is null) or btrim(coalesce(override_reason, '')) <> ''
  )
);
create index daily_attendance_date_idx on public.daily_attendance (date);
create index daily_attendance_review_idx on public.daily_attendance (date) where review_status = 'pending';

-- Append-only audit log of manual overrides. Rows are written only by the trigger
-- on daily_attendance; nobody (admin included) can edit or delete them via the API.
create table public.attendance_overrides (
  id                   bigint generated always as identity primary key,
  daily_attendance_id  uuid not null references public.daily_attendance (id) on delete restrict,
  student_id           uuid not null references public.students (id) on delete restrict,
  date                 date not null,
  admin_id             uuid not null references auth.users (id) on delete restrict,
  reason               text not null check (btrim(reason) <> ''),
  old_values           jsonb not null,
  new_values           jsonb not null,
  created_at           timestamptz not null default now()
);
create index attendance_overrides_day_idx on public.attendance_overrides (daily_attendance_id);
create index attendance_overrides_student_date_idx on public.attendance_overrides (student_id, date);

-- =============================================================================
-- Consent and grievances (D15, DPDP Act 2023)
-- =============================================================================

-- Versioned consent text shown in the app (signed letters live in docs/consent/).
create table public.consent_versions (
  id            uuid primary key default gen_random_uuid(),
  version       text not null unique check (btrim(version) <> ''),
  audience      text not null default 'student' check (audience in ('student', 'guardian')),
  title         text not null,
  body          text not null,
  published_at  timestamptz,  -- null = draft, not shown to students
  retired_at    timestamptz,
  created_at    timestamptz not null default now()
);

create table public.consents (
  id                     uuid primary key default gen_random_uuid(),
  student_id             uuid not null references public.students (id) on delete restrict,
  consent_version_id     uuid not null references public.consent_versions (id) on delete restrict,
  given_by_guardian      boolean not null default false,
  guardian_name          text,
  guardian_relationship  text,
  accepted_at            timestamptz not null default now(),  -- forced to server time for student inserts
  withdrawn_at           timestamptz,
  withdrawal_reason      text,
  app_version            text,
  created_at             timestamptz not null default now(),
  constraint consents_guardian_named check (not given_by_guardian or btrim(coalesce(guardian_name, '')) <> ''),
  constraint consents_withdrawal_order check (withdrawn_at is null or withdrawn_at >= accepted_at)
);
create unique index consents_one_active_per_version
  on public.consents (student_id, consent_version_id, given_by_guardian) where withdrawn_at is null;

create table public.grievances (
  id                   uuid primary key default gen_random_uuid(),
  student_id           uuid not null references public.students (id) on delete restrict,
  category             text not null default 'other',  -- e.g. attendance correction, tracking, data access
  related_date         date,
  daily_attendance_id  uuid references public.daily_attendance (id) on delete set null,
  message              text not null check (btrim(message) <> ''),
  status               text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'rejected')),
  resolution           text,
  resolved_by          uuid references auth.users (id) on delete set null,
  resolved_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index grievances_student_idx on public.grievances (student_id, created_at);
create index grievances_open_idx on public.grievances (created_at) where status in ('open', 'in_review');

-- =============================================================================
-- Retention settings (single row; D12)
-- =============================================================================

create table public.retention_settings (
  singleton           boolean primary key default true check (singleton),
  raw_location_days   integer not null default 60 check (raw_location_days between 1 and 3650),
  flagged_photo_days  integer not null default 30 check (flagged_photo_days between 1 and 3650),
  updated_at          timestamptz not null default now(),
  updated_by          uuid references auth.users (id) on delete set null
);
insert into public.retention_settings (singleton) values (true);

-- =============================================================================
-- updated_at triggers for every table that has the column
-- =============================================================================
do $$
declare
  t text;
begin
  for t in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables tb
        on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.column_name = 'updated_at'
  loop
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      t);
  end loop;
end;
$$;
