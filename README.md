# Clinical Postings Monitoring — MNR University

An app that tells the Placement Officer, with evidence, whether a student actually spent their clinical posting at the hospital.

**Status:** Background location passed a short adb test on a OnePlus Nord 2 (doze and swipe-away); full 6-hour runs on more brands still pending ([docs/field-test.md](./docs/field-test.md)). Built so far: the full attendance engine in `packages/shared` (tested), the Supabase schema with RLS (written, not yet run against a database), and the Placement Officer dashboard on local mock data. Not yet built: the real student app (login, check-in, selfie/QR checks), Edge Functions, and connecting the dashboard to Supabase. Client follow-ups: [OPEN_QUESTIONS.md](./OPEN_QUESTIONS.md).

## Running it

Needs Node 22+ and Corepack (bundled with Node). On Windows, Android builds also need Android Studio (for its SDK and bundled JDK).

```bash
corepack pnpm install          # install everything
corepack pnpm test             # shared logic tests
corepack pnpm typecheck        # all packages

# Android release APK → apps/mobile/dist/location-test.apk
corepack pnpm --filter mobile build:android
```

**Windows one-time setup** (each fixes a real failure we hit; details in `apps/mobile/scripts/build-android.mjs` and `apps/mobile/plugins/with-windows-native-build.js`):

- Keep the repo at a short path without spaces (we use `C:\dev\clinical-postings`). C++ build paths otherwise exceed 260 characters.
- Enable Windows long paths: `HKLM\SYSTEM\CurrentControlSet\Control\FileSystem\LongPathsEnabled = 1`.
- Give the Android SDK a space-free path. The script uses `C:\dev\android-sdk` if it exists:
  `New-Item -ItemType Junction -Path C:\dev\android-sdk -Target "$env:LOCALAPPDATA\Android\Sdk"`
- Install **CMake 3.31.6** in the SDK (Android Studio → SDK Manager → SDK Tools → Show Package Details). The default 3.22.1 ships a ninja that can't handle long paths.
- The script also works around a Java "Unable to establish loopback connection" bug on some Windows builds.

The release APK is signed with the debug key — fine for testing; a real release keystore is needed before distributing to students.

`apps/mobile/android/` is generated — never edit it by hand; change `app.json` or config plugins instead.

| Path | What |
| --- | --- |
| `packages/shared` | Attendance engine: geofence maths, dwell time, policy resolution, shift schedules, exceptions and the daily result. Pure TypeScript, tested. |
| `apps/mobile` | Expo student app. Currently the background-location field test. |
| `apps/web` | Placement Officer dashboard (Vite + React). Runs on localStorage mock data for now: `corepack pnpm --filter web dev`. |
| `supabase` | Database migrations, RLS policies and placeholder seed data. See `supabase/README.md`. |

## Client

- **Who:** Narendra Santosh Kumar, Placement Officer, MNR University, Sangareddy, Telangana.
- **Students covered:** Medical College students and School of Allied and Healthcare Sciences (SAHS) students (physiotherapy and other programs) on clinical postings. Exact programs and headcounts: to be confirmed.
- **Hospitals:** Partner hospitals in and around Sangareddy. The exact list, addresses and boundaries are **not confirmed yet** — do not invent them.

## The problem

Students are posted to partner hospitals for practical training. Some sign the paper attendance register, leave, and come back (or don't) to sign out. Some hospital staff cover for them. The paper register proves nothing about how long a student was there, so the Placement Officer can't trust attendance — and attendance decides eligibility, so it matters.

The goal is **attendance the Placement Officer can trust**, and where possible, evidence that the training happened. GPS tracking is one means to that end, not the goal itself.

## What we're building

1. **Student app** (Android first, iOS later) — check in/out at the assigned hospital, background presence tracking during the shift only, 3–4 random selfie (and optional ward QR) checks per shift, alerts.
2. **Placement Officer web app** — set up colleges, departments, batches, hospitals (boundaries drawn on a map), shifts, postings and attendance rules; see who is where today; review flagged days; reports (daily to yearly, custom range) exported to Excel and PDF.
3. **Backend** — stores configuration, evidence and results; computes whether each day counts.

Attendance rules are set by the Placement Officer in the dashboard, not in code. Example: ≥80% of the shift inside the boundary = full day, 75–80% = half day, below = absent. v1 covers attendance only (no clinical logbook) and runs on free tiers.

## How students might cheat, and what stops it

| Cheat | Countermeasure |
| --- | --- |
| Sign in, leave, come back | Geofence enter/exit events + periodic location checks give a time-inside-boundary figure for the shift |
| Staff mark them present | The paper register stops being the source of truth |
| Fake GPS app | Mock-location detection; flag rooted/developer-mode devices |
| Give the phone to a friend who goes instead | Random in-shift selfie with face match against the enrolled photo |
| Log in on someone else's phone | One account bound to one device; rebinding needs admin approval |
| (Optional, if hospitals allow) | Rotating QR code on a tablet in the ward, scanned during random checks |

## Hard realities we must design around

- **Background apps get killed** on many Android phones (Xiaomi, Vivo, Oppo, Realme), and iOS limits background location. Never rely on continuous GPS; rely on OS geofence events plus checks, and treat missing data explicitly.
- **GPS is poor inside concrete buildings.** Boundaries need a sensible margin based on reported accuracy — not a margin so large it includes the tea stall across the road.
- **Privacy law (DPDP Act 2023).** Track only during scheduled shift hours, with written consent and a clear purpose.
- **No iPhone or Mac on the team.** Android first; iOS builds via Expo's cloud build service; iOS testing deferred.

## Docs in this repo

| File | What it holds |
| --- | --- |
| [README.md](./README.md) | This overview |
| [DECISIONS.md](./DECISIONS.md) | Decisions made and proposed, with reasons. Read before choosing any tech or pattern. |
| [OPEN_QUESTIONS.md](./OPEN_QUESTIONS.md) | Questions for the client, and their answers once we have them |
| [CLAUDE.md](./CLAUDE.md) | Working rules for the coding agent |
| [docs/consent/](./docs/consent/) | Draft student and guardian consent letters (need university review) |
| [templates/](./templates/) | Student details spreadsheet for the Placement Officer to fill in |
| [docs/field-test.md](./docs/field-test.md) | How to run the background-location test on phones, and its results |
