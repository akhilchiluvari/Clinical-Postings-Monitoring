# Clinical Postings Monitoring — MNR University

An app that tells the Placement Officer, with evidence, whether a student actually spent their clinical posting at the hospital.

**Status:** Planning. No code yet. Most client answers are in; a few follow-ups are open (see [OPEN_QUESTIONS.md](./OPEN_QUESTIONS.md)). Tech stack chosen (see [DECISIONS.md](./DECISIONS.md)).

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
