# supabase/

Database for the clinical-postings app: schema, Row Level Security, server-side SQL functions and local seed data (D8, D9). Edge Functions are in `supabase/functions/`: first-login, admin-create-students, check-in, check-out, upload-evidence, compute-daily. Each has a pure `core.ts` tested with `deno test` (run from `supabase/functions`); none has run against a real Supabase stack yet. Students sign in as `<roll-number>@students.invalid` (see `_shared/login.ts`).

| File | What |
| --- | --- |
| `config.toml` | Supabase CLI config for the local stack (`project_id = "clinical-postings"`). Sign-ups disabled: accounts are created with the service role (D14). |
| `migrations/20261205120000_schema.sql` | Extensions (PostGIS, pgcrypto) and every table: org tree, students, devices, hospitals → sites → wards, shift templates, postings, policies + assignments, holidays, leave, exceptions, evidence (sessions, location samples, geofence events, selfie/QR checks), `daily_attendance`, override audit log, consents, grievances, retention settings. |
| `migrations/20261205120100_functions.sql` | `site_contains()` (PostGIS twin of `isSampleInside()` in `packages/shared`), `org_unit_ancestors()`, `effective_policy_id()`, retention purge, pg_cron schedule. |
| `migrations/20261205120200_rls.sql` | `is_admin()` / `current_student_id()`, RLS on every table (the migration fails if a table is missed), override audit trigger, `withdraw_consent()`, ward QR secret protection. |
| `migrations/20261205120300_storage.sql` | Private `flagged-photos` bucket, admin read policy. |
| `seed.sql` | Obviously fake data for local dev: "Placeholder Hospital A", Null Island coordinates, placeholder shift and policy. |

## Applying it

Needs Docker Desktop for the local stack. The CLI runs through npx (no global install).

```bash
# Local: start the stack, then rebuild the DB from migrations + seed.sql
npx supabase start
npx supabase db reset
# Studio: http://localhost:54323   API: http://localhost:54321

# Hosted project (once it exists)
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push            # applies migrations only; seed.sql is NOT pushed
```

After the first push, create the first admin: add a user under Authentication → Users, then in the SQL editor:

```sql
insert into public.admins (user_id, name)
select id, '<name>' from auth.users where email = '<email>';
```

If `pg_cron` couldn't be enabled by the migration (warning in the output), enable it under Database → Extensions and run:

```sql
select cron.schedule('purge-raw-evidence', '30 21 * * *', 'select public.purge_raw_evidence();');
```

## How it's meant to be used

- **Students write very little directly.** Only batched `location_samples` / `geofence_events` (de-duplicated on `(session_id, recorded_at)`; use `insert … on conflict do nothing`), `consents`, `grievances` and exception requests. A trigger stamps server time, copies `student_id` from the session, and silently drops readings outside the session's tracking window or after check-out (D15).
- **Trusted actions are Edge Functions with the service role** (D8, D10): account creation, device binding and rebinding, check-in/out (creates `shift_sessions` with server time and sets the tracking window), scheduling and answering selfie/QR checks (QR verified against `wards.qr_secret`), flagged-photo upload and deletion, and the summariser that writes `daily_attendance` and sets `shift_sessions.summarised_at`.
- **Reports read `daily_attendance` only** (D12). `final_band_label` / `final_credit` already apply any manual override.
- **Overrides**: admins set `override_band_label` / `override_credit` with `override_reason` on a `daily_attendance` row; a trigger stamps who/when and appends to `attendance_overrides` (read-only). Editing computed columns by hand is refused.
- **Ward QR secrets**: hidden from the API by column privileges. Clients must name columns (`select=id,name,…`), since `select=*` on `wards` is refused. Admins use `ward_qr_secret(ward_id)` / `rotate_ward_qr_secret(ward_id)`.
- **Retention**: `purge_raw_evidence()` runs nightly at 03:00 IST and deletes raw samples/events older than `retention_settings.raw_location_days` (default 60), only for summarised sessions. Flagged photos can't be deleted from SQL; a scheduled Edge Function should call `flagged_photos_due_for_deletion()`, delete via the Storage API, then null `photo_path`.
- **JSON shapes**: policy `bands` = `[{"label","min_percent","credit"}]` (snake_case form of `AttendanceBand` in `packages/shared`); shift `breaks` = `[{"label","start":"HH:MM","end":"HH:MM"}]` in the shift's local time. Both are validated by CHECK constraints.

## Not verified / open points

- **Never run against a real Postgres yet.** Written for Postgres 15+ / PostGIS 3 and reviewed by hand only. Run `npx supabase db reset` before relying on it, and fix whatever it reports.
- `config.toml` sets `major_version = 17`; match it to the hosted project.
- Assumes PostGIS is installed in the `extensions` schema (Supabase default for new projects). If a project already has it in `public`, the `extensions.` prefixes need changing.
- **Policy precedence between hospital and org unit** is my choice (posting > hospital > nearest org unit, then `priority`). D11 only says "most specific wins". Confirm with the Placement Officer.
- **Postings to any org unit**: `postings.org_unit_id` and `exceptions.org_unit_id` accept any unit (applies to everyone below it), not only batches. A personal posting should beat a batch posting on the same day; the server code has to do that, since no constraint enforces it.
- **Student login by roll number**: Supabase Auth needs an email or phone, so the account-creation Edge Function will have to map roll numbers to a synthetic login email. Not decided yet.
- **Offline selfie/QR answers**: answers go through an Edge Function so `responded_at` is server time. How to treat an answer recorded offline and synced late is not decided.
- `students.custom_fields` is not validated against `custom_field_definitions` in SQL; the import and dashboard must do it (zod in `packages/shared`).
- `sites.accuracy_margin_m` has no default on purpose (seed uses a placeholder 25 m). Pick a suggested value after the field test.
- Check-in/out positions on `shift_sessions` and positions on `verification_checks` are kept with the session. Only samples and geofence events are purged. Decide whether those should be purged too.
- `attendance_overrides.admin_id` references `auth.users` with `on delete restrict`, so an admin who has made overrides can't be deleted (by design, for the audit trail).
