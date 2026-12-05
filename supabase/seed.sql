-- =============================================================================
-- LOCAL DEVELOPMENT SEED — every value here is a PLACEHOLDER.
-- No real hospital, coordinate, shift time, student or rule is known yet
-- (see OPEN_QUESTIONS.md). Run automatically by `npx supabase db reset`; never
-- pushed to the hosted project unless someone passes --include-seed (don't).
--
-- Coordinates are at "Null Island" (0°N 0°E, in the Gulf of Guinea) on purpose,
-- so nobody mistakes them for a real site. Redraw boundaries in the dashboard.
-- =============================================================================

-- Org tree: University -> College -> Program -> Batch (unit types are admin-defined).
insert into public.org_units (id, parent_id, unit_type, name, sort_order) values
  ('00000000-0000-4000-8000-000000000101', null,                                   'University', 'Placeholder University', 0),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000101', 'College',    'Placeholder College',    0),
  ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-000000000102', 'Program',    'Placeholder Program',    0),
  ('00000000-0000-4000-8000-000000000104', '00000000-0000-4000-8000-000000000103', 'Batch',      'Placeholder Batch A',    0);

insert into public.custom_field_definitions (key, label, field_type, required) values
  ('example_field', 'Example custom field (PLACEHOLDER)', 'text', false);

-- Students have no auth account yet (user_id null); the account-creation Edge
-- Function creates one. The third student is under 18 to exercise guardian consent.
insert into public.students (id, roll_no, name, dob, mobile, batch_org_unit_id, custom_fields) values
  ('00000000-0000-4000-8000-000000000201', 'PLACEHOLDER-001', 'Placeholder Student One',   '2004-01-01', '0000000001',
   '00000000-0000-4000-8000-000000000104', '{"example_field": "placeholder"}'),
  ('00000000-0000-4000-8000-000000000202', 'PLACEHOLDER-002', 'Placeholder Student Two',   '2004-06-15', '0000000002',
   '00000000-0000-4000-8000-000000000104', '{}'),
  ('00000000-0000-4000-8000-000000000203', 'PLACEHOLDER-003', 'Placeholder Student Minor', '2009-03-01', '0000000003',
   '00000000-0000-4000-8000-000000000104', '{}');

update public.students
   set guardian_name = 'Placeholder Guardian', guardian_relationship = 'Guardian', guardian_mobile = '0000000009'
 where id = '00000000-0000-4000-8000-000000000203';

-- Hospitals, sites (PLACEHOLDER coordinates), wards (qr_secret generated randomly).
insert into public.hospitals (id, name, notes) values
  ('00000000-0000-4000-8000-000000000301', 'Placeholder Hospital A', 'PLACEHOLDER: not a real hospital'),
  ('00000000-0000-4000-8000-000000000302', 'Placeholder Hospital B', 'PLACEHOLDER: not a real hospital');

insert into public.sites (id, hospital_id, name, boundary, accuracy_margin_m) values
  ('00000000-0000-4000-8000-000000000311', '00000000-0000-4000-8000-000000000301',
   'Placeholder Site A (PLACEHOLDER coordinates)',
   -- PLACEHOLDER polygon, roughly 220 m x 220 m at Null Island. (lng lat order in WKT.)
   extensions.st_geogfromtext('SRID=4326;POLYGON((0 0, 0.002 0, 0.002 0.002, 0 0.002, 0 0))'),
   25),  -- PLACEHOLDER margin; tune after the field test
  ('00000000-0000-4000-8000-000000000312', '00000000-0000-4000-8000-000000000302',
   'Placeholder Site B (PLACEHOLDER coordinates)',
   extensions.st_geogfromtext('SRID=4326;POLYGON((0.01 0.01, 0.012 0.01, 0.012 0.012, 0.01 0.012, 0.01 0.01))'),
   25);

insert into public.wards (id, site_id, name) values
  ('00000000-0000-4000-8000-000000000321', '00000000-0000-4000-8000-000000000311', 'Placeholder Ward 1'),
  ('00000000-0000-4000-8000-000000000322', '00000000-0000-4000-8000-000000000312', 'Placeholder Ward 1');

-- PLACEHOLDER shift: the real shift times are not confirmed.
insert into public.shift_templates (id, name, start_time, end_time, days_of_week, breaks, late_grace_minutes) values
  ('00000000-0000-4000-8000-000000000401', 'PLACEHOLDER day shift (times not confirmed)', '09:00', '16:00',
   array[1, 2, 3, 4, 5, 6],
   '[{"label": "PLACEHOLDER break", "start": "13:00", "end": "13:45"}]',
   10);

-- Batch A at Hospital A for the next 30 days; Student Two individually at Hospital B (wins for them).
insert into public.postings (id, org_unit_id, student_id, hospital_id, site_id, ward_id, shift_template_id, start_date, end_date, notes) values
  ('00000000-0000-4000-8000-000000000501', '00000000-0000-4000-8000-000000000104', null,
   '00000000-0000-4000-8000-000000000301', null, '00000000-0000-4000-8000-000000000321',
   '00000000-0000-4000-8000-000000000401', current_date, current_date + 30, 'PLACEHOLDER posting'),
  ('00000000-0000-4000-8000-000000000502', null, '00000000-0000-4000-8000-000000000202',
   '00000000-0000-4000-8000-000000000302', '00000000-0000-4000-8000-000000000312', null,
   '00000000-0000-4000-8000-000000000401', current_date, current_date + 30, 'PLACEHOLDER individual posting');

-- PLACEHOLDER policies. Bands mirror the example in OPEN_QUESTIONS.md Q9; the real
-- rule is the Placement Officer's and is set in the dashboard.
insert into public.attendance_policies (id, name, description, bands, selfie_checks_per_shift, response_window_minutes, qr_required, max_gap_minutes, unknown_counts_as) values
  ('00000000-0000-4000-8000-000000000601', 'PLACEHOLDER default policy', 'Example only (OPEN_QUESTIONS Q9)',
   '[{"label": "Full day", "min_percent": 80, "credit": 1},
     {"label": "Half day", "min_percent": 75, "credit": 0.5},
     {"label": "Absent",   "min_percent": 0,  "credit": 0}]',
   3, 10, false, 15, 'absent'),
  ('00000000-0000-4000-8000-000000000602', 'PLACEHOLDER strict policy with QR', 'Example of a hospital-level override',
   '[{"label": "Full day", "min_percent": 85, "credit": 1},
     {"label": "Absent",   "min_percent": 0,  "credit": 0}]',
   4, 10, true, 10, 'absent');

insert into public.policy_assignments (policy_id, target_type, org_unit_id, hospital_id, priority) values
  ('00000000-0000-4000-8000-000000000601', 'org_unit', '00000000-0000-4000-8000-000000000101', null, 0),
  ('00000000-0000-4000-8000-000000000602', 'hospital', null, '00000000-0000-4000-8000-000000000302', 0);

insert into public.holidays (date, name, scope) values
  (current_date + 7, 'PLACEHOLDER holiday', 'global');

insert into public.leaves (student_id, start_date, end_date, leave_type, reason, approved_by) values
  ('00000000-0000-4000-8000-000000000201', current_date + 10, current_date + 11, 'PLACEHOLDER', 'PLACEHOLDER leave', null);

-- Example exception types from DECISIONS.md D11 (admin can rename/remove them).
insert into public.exception_types (id, name, description, alternate_site_allowed, counts_as_excused, student_requestable) values
  ('00000000-0000-4000-8000-000000000701', 'Outreach camp (example)',  'PLACEHOLDER', true,  false, true),
  ('00000000-0000-4000-8000-000000000702', 'Official errand (example)', 'PLACEHOLDER', false, true,  true),
  ('00000000-0000-4000-8000-000000000703', 'Inter-hospital transfer (example)', 'PLACEHOLDER', true, false, false);

insert into public.consent_versions (version, audience, title, body, published_at) values
  ('v0-placeholder', 'student', 'PLACEHOLDER consent (not reviewed)',
   'PLACEHOLDER text. The real consent wording is in docs/consent/ and must be reviewed by the university before use.',
   now());

-- -----------------------------------------------------------------------------
-- Admin account (local only). Create a user in Studio (http://localhost:54323 ->
-- Authentication -> Add user), then run:
--
--   insert into public.admins (user_id, name)
--   select id, 'Placeholder Admin' from auth.users where email = 'admin@example.test';
-- -----------------------------------------------------------------------------
