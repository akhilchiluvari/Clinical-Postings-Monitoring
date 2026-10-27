# AGENTS.md - System Context & Operational Instructions

## 1. Project Identity & Goal
* **Project**: MNR University Clinical Attendance & Anti-Ghosting Platform
* **Client**: Placement Officer, MNR University (Sangareddy, Telangana)
* **Target Users**: Medical Interns (MBBS), SAHS Physiotherapy (BPT/MPT), Nursing students on external hospital rotations in Sangareddy.
* **Core Problem**: Students signing physical hospital attendance sheets and leaving ("ghosting"), staff collusion, buddy punching, and fake GPS spoofing.
* **Core Rule**: Students must accumulate **$\ge 80\%$ dwell time** within the hospital compound during their shift to receive attendance credit.

---

## 2. Team & Ownership
* **Akhil Chiluvari**: Full-Stack Architecture, Placement Officer Command Portal (`web/`), PostGIS / Database Services.
* **Shanmuka Priya**: Cross-Platform Mobile Client (`mobile/`), Device Sensors, Biometric/Selfie Camera, GPS background engine.
* **AI Agents (Antigravity, Claude, etc.)**: Always consult [COLLABORATION.md](./COLLABORATION.md) and [ARCHITECTURE.md](./ARCHITECTURE.md) before making structural edits.

---

## 3. Directory Layout Standard

```
Placement Officer's Website/
├── README.md               # Master executive project overview
├── PROJECT_BRIEF.md        # Detailed domain requirements & cheat vectors
├── ARCHITECTURE.md         # Database schema, math equations, API contracts
├── COLLABORATION.md        # Conflict-prevention guide for Akhil & Shanmuka Priya
├── AGENTS.md               # Context & instructions for AI coding assistants
├── .gitignore              # Repository gitignore rules
├── web/                    # Placement Officer Web Command Center (Next.js 14+)
├── mobile/                 # Student Mobile App (React Native / Expo)
└── shared/                 # Shared TypeScript models, geofence math, mock data
```

---

## 4. Anti-Fraud Rules & Implementation Constraints

1. **Anti-Mock GPS**: Always test for Android `isFromMockProvider()` and iOS simulated location flags. Never trust client device time—always cross-check with server timestamps.
2. **Single-Device Hardware Binding**: Every student is bound to `boundDeviceId`. Reject check-in attempts from unauthorized hardware IDs.
3. **Surprise Liveness Challenge**: Mid-shift selfie prompts must have an expiration window (7–10 minutes) and require front-facing camera verification.
4. **Indoor Drift Grace Buffer**: Never enforce an unyielding rigid 50m circular radius for indoor hospital wards. Always combine campus polygons with an adaptive 75m–150m accuracy buffer.
5. **Dwell Time Calculation**: Dwell time is computed as $\text{In-Perimeter Minutes} / \text{Effective Shift Minutes}$. Excused break time (up to 45 mins) is deducted from the denominator.

---

## 5. Coding & Workflow Guidelines

* **Contract-First**: Whenever schema or API changes are needed, update `shared/types.ts` first.
* **Preserve Documentation**: Maintain docstrings, comments, and existing tests.
* **No Unsolicited File Deletions**: Always confirm with Akhil before deleting non-trivial files or dependencies.
* **Clean Commits**: Keep commits concise and prefixed with `feat(web):`, `feat(mobile):`, `fix(api):`, or `docs:`.
