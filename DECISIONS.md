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

### D4. Android first; iOS route still open — Accepted (2026-12-05)
No iPhone or Mac on the team. Build and test on Android; keep code cross-platform; build iOS in the cloud with EAS. iOS can't be installed from a website — it needs App Store or TestFlight and a $99/yr Apple Developer account (OPEN_QUESTIONS F2).

### D5. Distribution — Proposed
- Android: signed APK hosted on **GitHub Releases**, linked from a small download page. In-app update check against the latest release.
- Placement Officer: **web app** (installable as a PWA), not a native app. Reasons: big screens for maps and tables, Excel/PDF downloads, one deploy updates it, works on any PC.
- Download page and dashboard hosted on **Cloudflare Pages** (free tier allows commercial use; Vercel's free tier does not).

---

## Tech stack

### D6. Student app — Accepted (2026-12-05)
- **Expo** (latest SDK) with **development builds** (not Expo Go), TypeScript strict, **Expo Router**.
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
**pnpm workspaces**. Tests: **Vitest** for shared logic and SQL-facing code.

---

## Rules and data

### D10. Attendance is decided on the server — Accepted (2026-12-05)
The app sends raw evidence; the server computes the result. The client never sends "I was present 85%".

### D11. Configuration model — Accepted (2026-12-05)
- **Org tree**: admin-defined units of any type and depth (university → college/school → department → program → batch). Students belong to a batch.
- **Hospitals** → **sites** (boundary polygon drawn on a map, plus a GPS accuracy margin) → **wards** (each with a QR secret).
- **Shift templates**: start/end, days of week, break window(s), late-entry grace.
- **Postings**: batch or individual student → hospital (and optionally ward) → date range → shift template.
- **Attendance policies**: ordered bands (e.g. ≥80% full day, 75–80% half day, below absent), selfie checks per shift, response window, QR required or not. A policy attaches to an org unit, hospital or posting; **most specific wins**.
- **Calendar**: holidays and approved leave per student (OPEN_QUESTIONS F7).
- Each day's result stores a **snapshot of the policy used**. Changing a policy affects future days only, unless the admin explicitly recomputes a date range.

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

### D14. Student accounts — Proposed (OPEN_QUESTIONS F3)
Admin bulk-imports students from CSV. Students log in with roll number + password set on first login; the account binds to that phone. No SMS OTP (costs money).

### D15. Privacy — Accepted (2026-12-05)
Track location only during scheduled shifts, and show clearly when tracking is on. In-app consent (versioned and stored) plus signed letters collected by the Placement Officer. A student can see their own data. Retention limits as in D12. Under-18 students would need guardian consent (F4).

### D16. Conventions — Accepted (2026-12-05)
- TypeScript strict everywhere; shared types and zod schemas live in `packages/shared`.
- Timestamps stored in UTC (ISO 8601), displayed in IST.
- Coordinates as `{ latitude, longitude }`; distances in metres; durations in seconds.
