# Open questions for the client

Client: Narendra Santosh Kumar (Placement Officer). Answers below were given by Akhil; items marked **(confirm)** still need Narendra Sir's word. When an answer settles a decision, update [DECISIONS.md](./DECISIONS.md).

## Still open
- **iOS route (F2).** v1 is Android only. Akhil will discuss App Store / TestFlight ($99/yr Apple account) with Narendra Sir. (confirm)
- **Under-18 students (F4).** Believed to be none or very few. Template collects date of birth so the system can spot minors and ask for guardian consent. (confirm)
- **Consent letters.** Drafts in [docs/consent/](./docs/consent/) need review by the university (ideally someone with legal knowledge) before use. (confirm)
- **App name (F6).** Shortlist below; Narendra Sir to pick. (confirm)
- **Who assigns postings (Q6).** Placement Officer for now. (confirm)
- **Rule defaults in the attendance engine (2026-12-05).** `packages/shared` currently assumes the following; each should become an admin setting if Narendra Sir wants it different. (confirm)
  - A day fully covered by an approved exception (e.g. outreach camp) shows as **excused** (no credit, like a holiday), not as present.
  - The "data gap" flag fires when the phone goes silent for longer than the policy's max gap, even over lunch.
  - Holidays and leave for night shifts are matched on the shift's **start** date. Leave is whole days only; part-day absences go through exceptions.
  - A selfie/QR check answered after its response window counts as **missed**.
  - If an exception type allows both an alternate site and excused time, the alternate site is used when one is given.

## Follow-ups (answered 2026-12-05)
- **F1. Off-site duty.** Possibly. Must be configurable: admin-defined exception types, pre-scheduled or requested by the student and approved. The platform must handle exceptional cases flexibly.
- **F2. iOS.** Android only for now.
- **F3. Student accounts.** Yes: roll number + password set on first login, bound to the phone. Admin can add students one by one **and** by spreadsheet bulk upload, and edit every detail. Narendra Sir gets a template to collect details in the right format: [templates/](./templates/).
- **F4. Under 18?** Mostly not; guardian consent where needed.
- **F5. Headcount.** About 300 students.
- **F6. App name.** Distributed from our own website, not the Play Store. Shortlist:
  OnRounds · WardCheck · PostingPal · Shift Proof · ClinIQ Attend · MNR Clinical Pass · Rotation · Presentia · DutyMark · Attendo · CareShift · Bedside · WardLog · RoundTrip · Clinica · PostCheck · TrueShift · InWard
- **F7. Holidays and leave.** Yes: admin manages a holiday calendar and approved leave per student.

## Scale and people
1. Students by program? — Unknown. **Admin creates any college / school / department / program / batch himself.**
2. Which hospitals? — Unknown. **Admin adds hospitals himself**, drawing each boundary on a map.
3. Who uses the dashboard? — Only the Placement Officer for now. Design for more admin roles later.
4. Android vs iPhone? — Roughly 70 / 30 (guess).

## Attendance rules
5. Shift timings? — **Fully configurable by admin.**
6. Who assigns postings? — Placement Officer for now (confirm).
7. Lunch? — Allowed to leave; break window configured in advance by the admin.
8. Source of the 80% figure? — The Placement Officer's own rule.
9. Below threshold? — Absent. **Bands editable in the dashboard** (e.g. ≥80% full, 75–80% half, below absent).
10. Off-site during posting? — See F1.

## How strict
11. Random selfie checks? — About 3–4 per shift, configurable.
12. Face recognition? — Yes, done as cheaply as possible on free tiers.
13. Ward QR or beacon? — QR allowed.
14. Hospital supervisors in the loop? — No.
15. Phone change approval? — Placement Officer.

## Beyond attendance
16. Logbook in v1? — No, attendance only.
17. Reports? — Daily, weekly, monthly, yearly, custom range; Excel and PDF export; efficient on the free tier.
18. Alerts? — Students only.

## Admin, legal, money
19. Consent? — In-app consent plus signed letters collected by Narendra Sir. Track only when and where the student is scheduled.
20. Data location rules? — None; must comply with Indian law (DPDP Act 2023).
21. Distribution? — Download from our own website (like Blurt). Placement Officer uses a web app. No university IT involvement.
22. Budget? — None initially; free tiers only.
23. Running costs after launch? — If it succeeds, Narendra Sir asks the university to cover them.
