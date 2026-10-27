# MNR University - Clinical Training & Internship Attendance Verification System
### Anti-Ghosting, Geofenced Dwell-Time & Clinical Compliance Platform

![MNR University Project](https://img.shields.io/badge/Client-MNR%20University-blue?style=for-the-badge)
![Status-Planning](https://img.shields.io/badge/Status-Architecture%20%26%20Planning-green?style=for-the-badge)
![Target-Platforms](https://img.shields.io/badge/Platforms-Android%20%7C%20iOS%20%7C%20Web%20Dashboard-purple?style=for-the-badge)

---

## 📌 Executive Summary & Client Context

**Client**: MNR University, Sangareddy, Telangana.  
**Key Stakeholders**:
- **Placement & Clinical Training Officer**: Oversees external clinical postings, hospital affiliations, training compliance, and student career readiness.
- **Participating Colleges**:
  1. **MNR Medical College & Hospital** (MBBS Interns / CRMI Rotations).
  2. **School of Allied and Healthcare Sciences (SAHS)**:
     - Bachelor of Physiotherapy (BPT) & Master of Physiotherapy (MPT).
     - Allied Health Sciences (Radiology, Lab Technology, Emergency Care).
  3. **College of Nursing** (B.Sc / M.Sc Nursing clinical postings).
- **Partner Hospitals**: Network of affiliated government and private healthcare facilities in and around Sangareddy (e.g., Sangareddy Government District Hospital, Balaji Multispeciality Hospital, Mythri Neuro-Rehab, MNR Rural Health Training Centre).

---

## 🚨 The Core Problem: Clinical Attendance Fraud & Ghosting

1. **The Ghosting Culture**: Students are assigned to external hospital wards for mandatory bed-side practical training. Instead of attending, students visit the hospital for 2 minutes, sign the physical attendance register, and disappear for the entire day.
2. **Staff Collusion**: Students build rapport or sweet-talk local hospital staff/ward clerks to sign attendance registers on their behalf or cover for their absence.
3. **Paper Register Inefficacy**: Physical paper sheets provide zero temporal proof—they cannot prove whether a student stayed for 5 minutes or 7 hours.
4. **Accreditation & Competency Crisis**:
   - Regulatory bodies (NMC - National Medical Commission, UGC, State Paramedical Council) mandate **minimum 80% practical attendance** to be eligible for exams and graduation.
   - Without genuine clinical hours, medical and physiotherapy students graduate without crucial patient-handling skills, directly harming hospital reputations and patient safety.

---

## 💡 The Solution: 5-Pillar Anti-Ghosting Ecosystem

```
       ┌─────────────────────────────────────────────────────────────┐
       │                  MNR UNIVERSITY ECOSYSTEM                   │
       └──────────────────────────────┬──────────────────────────────┘
                                      │
            ┌─────────────────────────┴─────────────────────────┐
            ▼                                                   ▼
┌───────────────────────────────┐               ┌───────────────────────────────┐
│       STUDENT MOBILE APP      │               │   PLACEMENT OFFICER PORTAL    │
│       (Android & iOS)         │               │     (Web Command Center)      │
├───────────────────────────────┤               ├───────────────────────────────┤
│ • GPS Geofence Dwell Tracking │               │ • Live Sangareddy Map Radar   │
│ • Anti-Mock GPS & Root Guard  │               │ • Anomaly & Fraud Flagging    │
│ • Single-Device Hardware Lock │  API / Cloud  │ • Hospital Roster Scheduling  │
│ • Random Selfie Liveness Test │ ◄───────────► │ • Shift Policy & Radius Setup │
│ • Clinical Digital Logbook    │               │ • Geofence Polygon Builder    │
│ • Live Shift & Break Timer    │               │ • NMC / NAAC Attendance Export│
└───────────────────────────────┘               └───────────────────────────────┘
```

1. **Continuous Geofenced Dwell-Time Engine (The 80% Rule)**:
   - Evaluates whether the student actually stayed inside the hospital compound for **$\ge 80\%$** of the scheduled shift hours (e.g., 336 minutes out of a 420-minute / 7-hour shift).
   - Allows a configurable break window (e.g., 45 minutes for lunch) that does not penalize their score.
2. **Hybrid Campus Polygon + Indoor Signal Drift Buffer**:
   - Custom polygon boundaries cover the entire hospital compound (OPD, Emergency, Physiotherapy blocks, canteen).
   - Includes a 75m–150m accuracy buffer to account for GPS signal loss in thick concrete hospital wards and basement rehab centers.
3. **Single-Device Cryptographic Hardware Lock**:
   - Each student account is bound to a single physical device hardware ID (UUID / Secure Enclave).
   - Prevents "buddy punching" where a student gives their phone to a friend.
4. **Surprise Mid-Shift AI Selfie Liveness Challenge**:
   - At a randomized time during the shift (e.g. between 11:30 AM and 2:30 PM), the app alerts the student with a 7-minute timer to submit a live front-camera selfie inside the hospital ward.
5. **Digital Clinical Case Logbook (Proof of Practical Work)**:
   - Students submit a daily log of clinical cases attended, procedures assisted, and supervising doctor/RMO name before checking out.

---

## 👥 Engineering Team & Collaboration

- **Akhil Chiluvari**
- **Shanmuka Priya**

See [COLLABORATION.md](./COLLABORATION.md) for the team git workflow, module ownership, branch conventions, and conflict-prevention strategies.

---

## 📂 Project Documentation Map

| Document | Purpose |
| :--- | :--- |
| **[README.md](./README.md)** | This document. Master project overview and executive summary. |
| **[PROJECT_BRIEF.md](./PROJECT_BRIEF.md)** | Full client requirements, stakeholder analysis, and cheat vectors. |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | Technical design, database schema, math algorithms, and APIs. |
| **[COLLABORATION.md](./COLLABORATION.md)** | Team git workflow, module boundaries for Akhil & Shanmuka Priya. |
| **[AGENTS.md](./AGENTS.md)** | Guidelines, context memory, and rules for AI assistants and contributors. |

---

## 🛠️ Tech Stack Overview

- **Student Mobile App**: React Native with Expo (TypeScript) — Native iOS & Android, high UX polish, zero lag.
- **Placement Officer Command Portal**: Next.js 14+ (App Router), TypeScript, Tailwind CSS, Leaflet/Mapbox GL, Lucide Icons.
- **Backend & Database**: Node.js / Next.js Server API + PostgreSQL (with PostGIS for spatial queries `ST_Contains`).
