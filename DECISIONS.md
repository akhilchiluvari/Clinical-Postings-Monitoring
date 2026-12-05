# Decisions

Each entry is **Accepted** (settled), **Proposed** (our plan, pending a client answer or a spike), or **Spike** (must be proven on real phones before we rely on it). Change an entry by editing it and noting the date and reason — don't silently contradict it in code.

---

## Product

### D1. One developer — Accepted (2026-12-05)
Akhil builds this alone with Claude Code. The repo docs plus git history are the context.

### D2. Everything is configured by the admin, nothing is hard-coded — Accepted (2026-12-05)
The client wants "insane customization". No college, department, hospital, shift time, threshold or check count lives in code. See D11 for the model.

### D3. Scope of v1 — Accepted (2026-12-05)
Attendance only (no clinical logbook). One admin role (Placement Officer), built so more admin roles can be added later. Hospital supervisors are not in the loop. Students receive alerts; parents don't.

---

## Platforms and distribution

### D4. v1 is Android only — Accepted (2026-12-05)
No iPhone or Mac on the team. v1 ships Android only. Keep code cross-platform so an iOS build (EAS cloud) is possible later; iOS can't be installed from a website, so it would need App Store or TestFlight and a $99/yr Apple Developer account. Akhil to discuss with Narendra Sir.

### D5. Distribution — Accepted (2026-12-05)
Same pattern as Blurt: our own website, no Play Store.
- Android: signed APK attached to **GitHub Releases**. The download page's link redirects to the latest release's APK, so downloads never hit Supabase (300 students × one APK is no load on our backend).
- Download page includes a short "allow install from this source" guide with screenshots for common phone brands.
- The app checks the latest release on launch and prompts to update; the server can enforce a minimum app version.
- Placement Officer: **web app** (installable as a PWA), not a native app. Reasons: big screens for maps and tables, Excel/PDF downloads, one deploy updates it, works on any PC.
- Download page and dashboard hosted on **Cloudflare Pages** (free tier allows commercial use; Vercel's free tier does not).

---

## Tech stack

### D6. Student app — Accepted (2026-12-05)
- **Expo SDK 58** (React Native 0.88, React 19.3) with **development builds** (not Expo Go), TypeScript strict, **Expo Router** (routes in `src/app/`). Add native packages with `npx expo install`, never plain `pnpm add`.
- Local log/offline queue: **expo-sqlite**.
- UI: **NativeWind** (Tailwind classes) + **Reanimated** for motion, **expo-haptics**.
- Server state: **TanStack Query**. Small local state: **Zustand**. Forms: **react-hook-form + zod**.
- Camera, QR scanning, face detection: **react-native-vision-camera** (+ ML Kit face detection).
- Location: **expo-location + expo-task-manager** (OS geofencing + background updates) — **Spike**, see D13.
- Push: **expo-notifications** via Expo's push service (free).
- Secrets on device: **expo-secure-store**.

### D7. Dashboard — Accepted (2026-12-05)
- **Vite + React + TypeScript**, **TanStack Router + TanStack Query**. A single-page app is enough: Supabase is the backend, so Next.js's server would be unused weight.
- UI: **Tailwind + shadcn/ui**. Tables: **TanStack Table**. Charts: **Recharts**.
- Maps: **MapLibre GL** with a free tile provider; boundary drawing with **Terra Draw**.
- Exports generated **in the browser** (no server cost): **ExcelJS** for .xlsx, **pdfmake** for PDF.

### D8. Backend — Accepted (2026-12-05)
**Supabase** (free tier): Postgres + **PostGIS**, Auth, Storage, Row Level Security on every table, **Edge Functions** for anything that must be trusted (check-in, QR verification, device binding, account creation), **pg_cron** for scheduled jobs.
Free-tier limits to respect (check current numbers): ~500 MB database, ~1 GB file storage, ~5 GB egress/month; projects pause after a week with no activity (daily use prevents this).

### D9. Repo layout — Accepted (2026-12-05)
```
apps/mobile      Expo student app
apps/web         Placement Officer dashboard
packages/shared  Types, zod schemas, attendance-rule logic, geo math (used by app, web and tests)
supabase/        Migrations, RLS policies, edge functions, seed data
```
**pnpm 10 workspaces** with `nodeLinker: hoisted` (flat node_modules; React Native tooling is most reliable that way). pnpm 12 was tried and failed under Corepack (2026-12-05). TypeScript 6 to match Expo. Tests: **Vitest** for shared logic and SQL-facing code.
`packages/shared` is consumed as TypeScript source (no build step); Metro and Vitest compile it directly.

---

## Rules and data

### D10. Attendance is decided on the server — Accepted (2026-12-05)
The app sends raw evidence; the server computes the result. The client never sends "I was present 85%".

### D11. Configuration model — Accepted (2026-12-05)
- **Org tree**: admin-defined units of any type and depth (university → college/school → department → program → batch). Students belong to a batch.
- **Hospitals** → **sites** (boundary polygon drawn on a map, plus a GPS accuracy margin) → **wards** (each with a QR secret).
- **Shift templates**: start/end, days of week, break window(s), late-entry grace.
- **Postings**: batch or individual student → hospital (and optionally ward) → date range → shift template.
- **Attendance policies**: ordered bands (e.g. ≥80% full day, 75–80% half day, below absent), selfie checks per shift, response window, QR required or not. A policy attaches to an org unit, hospital or posting; **most specific wins**. Order as implemented (2026-12-05, in `packages/shared/src/policy.ts` and `supabase` `effective_policy_id`): posting → hospital → nearest org unit up the student's tree; an explicit priority breaks ties at the same level. Whether hospital should beat the student's own batch is to be confirmed with the client.
- **Calendar**: holidays (global or per org unit / hospital) and approved leave per student.
- **Exceptions** (off-site duty and anything unusual): admin-defined exception types (e.g. outreach camp, inter-hospital transfer, official errand). An exception can be scheduled in advance by the admin (for a student or batch, a date/time range, and optionally an alternate site with its own boundary) or requested by the student in the app with a reason and approved by the admin. During an approved exception, tracking follows the alternate site or the time counts as excused, per the exception type's settings.
- **Manual override**: the admin can set any day's result by hand with a mandatory reason; it is kept in an audit log.
- Each day's result stores a **snapshot of the policy used**. Changing a policy affects future days only, unless the admin explicitly recomputes a date range.
- Design rule: when a new edge case appears, prefer adding a configurable option over a code special-case.

### D12. Built to stay inside the free tier — Accepted (2026-12-05)
- Location: rely on geofence enter/exit events plus sparse samples (every few minutes, only during the shift), never a continuous stream.
- A nightly job (and a job at shift end) turns raw evidence into one **daily_attendance** row per student per day. Dashboards and reports read only these summary rows.
- Raw location samples are deleted after a configurable period (default 60 days) once summarised.
- Selfies: face matching runs **on the phone**; the server stores the match score, not the photo. A small compressed photo is kept only when a check is flagged, and deleted after a configurable period (default 30 days).
- Uploads are batched; the app works offline during the shift and syncs later.

### D13. Verification layers — Accepted (2026-12-05), with spikes
1. Check-in/out only inside the assigned site's boundary, during the shift window. Server checks time, not the phone's clock.
2. Time inside boundary from geofence events + samples. Data gaps are recorded as "unknown", not assumed present. **Spike:** prove expo-location survives a full shift on aggressive Android phones (Xiaomi, Vivo, Oppo, Realme). Fallback: Transistorsoft background-geolocation (paid license for Android release builds).
3. 3–4 random selfie checks per shift (configurable). Simple liveness prompt (blink / turn head) via ML Kit, then on-device face match against the enrolled photo. **Spike:** pick a small open face-embedding model and run it on-device.
4. Random checks may also require scanning the **rotating ward QR** (a time-based code shown by a cheap phone or tablet at the ward, verified by the server). Optional per policy.
5. Mock-location flag and root/developer-mode detection. Failures flag the day for review.
6. One device per account; rebinding is approved by the Placement Officer.
Borderline or flagged days go to a review queue; the Placement Officer decides.

### D14. Student accounts — Accepted (2026-12-05)
- Admin adds students **one by one** in the dashboard or **in bulk** from a spreadsheet (.xlsx or .csv), and can edit every field later.
- Bulk import validates every row first and shows errors (missing fields, duplicate roll numbers, unknown batch) before anything is saved.
- The dashboard offers a downloadable import template generated from the admin's own org tree; [templates/](./templates/) holds the starter version for collecting data now.
- Admin can add custom student fields without code changes.
- Students log in with roll number + a password they set on first login; the account binds to that phone. No SMS OTP (costs money). Password reset and phone rebinding go through the Placement Officer.

### D15. Privacy — Accepted (2026-12-05)
- Track location **only** when the student has a scheduled posting that day, **only** during that shift window (plus a small margin for check-in/out), and stop immediately at check-out or shift end.
- A visible notification shows whenever tracking is on.
- Collect only what's needed: no contacts, no files, no location outside shifts, no photos stored by default (D12).
- Consent: versioned in-app consent recorded per student, plus signed letters ([docs/consent/](./docs/consent/)). Guardian consent for students under 18 (detected from date of birth).
- Students can see their own attendance and tracking data, and raise a grievance or correction request in the app.
- Withdrawing consent is possible; the student then falls back to whatever manual attendance process the university sets.
- Retention limits as in D12.

### D17. Sizing — Accepted (2026-12-05)
Plan for about 300 students. At that size the free tier is comfortable: roughly 15,000 location rows a day, pruned after 60 days. Revisit if numbers grow past ~1,000.

### D16. Conventions — Accepted (2026-12-05)
- TypeScript strict everywhere; shared types and zod schemas live in `packages/shared`.
- Timestamps stored in UTC (ISO 8601), displayed in IST.
- Coordinates as `{ latitude, longitude }`; distances in metres; durations in seconds.
