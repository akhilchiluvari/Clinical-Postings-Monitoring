# Decisions

Each entry is **Accepted** (settled) or **Proposed** (our plan, pending client answers or a spike). Change an entry by editing it and noting the date and reason — don't silently contradict it in code.

---

## D1. One developer — Accepted (2026-12-05)
Akhil builds this alone with Claude Code. No multi-agent sync files or handoff docs are needed; the repo docs plus git history are the context.

## D2. Android first, iOS later — Accepted (2026-12-05)
We have no iPhone or Mac. Build and test on Android. Keep code cross-platform, produce iOS builds through Expo's cloud build (EAS), and do iOS testing at the end on a borrowed device / TestFlight. Needs an Apple Developer account ($99/yr) before iOS release.

## D3. Student app: React Native with Expo — Accepted (2026-12-05)
- TypeScript, Expo SDK, **development builds** (not Expo Go — background location and native modules need a custom build).
- Location: `expo-location` + `expo-task-manager` (OS geofencing and background updates). Camera: `expo-camera`.
- Why: one codebase for Android and iOS, good native access, fast iteration, cloud iOS builds without a Mac.
- Native modules may be added where Expo falls short (e.g. mock-location detection, device integrity). Record them here.

## D4. Monorepo layout — Proposed
```
apps/mobile      Expo student app
apps/web         Placement Officer dashboard
packages/shared  Types, attendance rules, geofence math (used by both)
supabase/        Database migrations, policies, edge functions
```
Package manager: pnpm workspaces.

## D5. Backend: Supabase — Proposed
Postgres + PostGIS (hospital boundaries, point-in-polygon), Auth, Storage (selfies), Row Level Security, Edge Functions for server-side checks.
Why: one managed service covers database, auth, file storage and server functions; PostGIS suits geofences; generous free tier for a pilot.
Open: whether the university requires on-premise data storage (see OPEN_QUESTIONS).

## D6. Dashboard: Next.js — Proposed
Next.js (App Router), TypeScript, Tailwind CSS. Map: MapLibre or Leaflet with OpenStreetMap tiles (no paid map key needed). Decide when building the dashboard.

## D7. Attendance is decided on the server — Accepted (2026-12-05)
The app sends raw evidence (geofence events, location samples with accuracy and mock flag, check results). The server computes the day's result. The client never sends "I was present 85%". Rules (threshold, breaks, grace periods) live in config, not code constants, because the client hasn't fixed them yet.

## D8. Layered verification, not GPS alone — Proposed
1. Check-in and check-out only inside the assigned hospital's boundary, during the scheduled shift.
2. Time inside boundary from OS geofence events + periodic location samples. Gaps in data are recorded as "unknown", not assumed present.
3. A few **random** selfie checks per shift (number to confirm with client — not every few minutes), with face match against the enrolled photo.
4. Mock-location and device-integrity checks; failures are flagged for review, not silently ignored.
5. One device per account; rebinding needs admin approval.
6. Optional: rotating ward QR code, if hospitals agree.

Borderline or flagged days go to a review queue for the Placement Officer rather than being auto-failed.

## D9. Privacy — Accepted (2026-12-05)
Track location only during scheduled shift windows. Explicit in-app consent. Keep only what's needed, for a defined period. The app must make clear to the student when tracking is on.

## D10. Conventions — Accepted (2026-12-05)
- TypeScript strict everywhere.
- Timestamps stored in UTC (ISO 8601), displayed in IST.
- Coordinates as `{ latitude, longitude }`.
- Distances in metres, durations in seconds in data; formatted only for display.
