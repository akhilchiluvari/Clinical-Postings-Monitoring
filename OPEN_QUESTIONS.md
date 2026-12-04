# Open questions for the client

Client: Narendra Santosh Kumar (Placement Officer). Answers below were given by Akhil on 2026-12-05; items marked **(confirm)** still need Narendra Sir's word. When an answer settles a decision, update [DECISIONS.md](./DECISIONS.md).

## Still open
- **F1. Legitimate off-site duty (re Q10).** Are students ever *officially* sent away from the assigned hospital during a shift — outreach camps, a home visit, a different block across the road? If yes, the app needs an "approved off-site" exception; if no, every exit counts against them.
- **F2. iOS distribution.** iPhone apps can't be installed from a website. Options: App Store, TestFlight (both need a $99/yr Apple Developer account), or Android-only for v1. Which?
- **F3. Student login.** Proposed: admin bulk-imports students (CSV), each logs in with roll number + password set on first login, and the account binds to that phone. OK? (Free; avoids paid SMS OTP.)
- **F4. Any students under 18?** If yes, DPDP needs a parent/guardian's consent for them.
- **F5. Rough headcount.** Even a guess (200? 1,000? 3,000?) — it decides whether the free tier lasts months or weeks.
- **F6. App name.** Shortlist to show Narendra Sir: **OnRounds**, **WardCheck**, **ClinIQ Attend**, **PostingPal**, **MNR Clinical Pass**, **Shift Proof**. (Check Play Store for clashes before choosing.)
- **F7. Holidays and leave.** Assumed: admin manages a holiday calendar and can mark approved leave per student. (confirm)

## Scale and people
1. Students by program? — Unknown. **Admin must be able to create any college / school / department / program / batch himself.** No fixed list in code.
2. Which hospitals? — Unknown. **Admin adds hospitals himself**, including drawing each boundary on a map.
3. Who uses the dashboard? — Only the Placement Officer for now. Design for more admin roles later.
4. Android vs iPhone? — Roughly 70 / 30 (guess).

## Attendance rules
5. Shift timings? — Unknown; **fully configurable by admin.**
6. Who assigns postings? — Placement Officer for now (confirm). Another managing role may be added later.
7. Lunch? — Allowed to leave; the break window is configured in advance by the admin.
8. Source of the 80% figure? — The Placement Officer's own rule.
9. Below threshold? — Absent. **Thresholds and bands must be editable in the dashboard** (e.g. ≥80% full day, 75–80% half day, <75% absent) with no code change.
10. Off-site during posting? — Misread as "do students skip?" (yes, constantly). Real question re-asked as F1.

## How strict
11. Random selfie checks? — Yes, about 3–4 per shift (make it configurable).
12. Face recognition? — Yes, but as cheaply as possible on free tiers.
13. Ward QR or beacon? — QR is allowed.
14. Hospital supervisors in the loop? — No, take them out.
15. Phone change approval? — Placement Officer.

## Beyond attendance
16. Logbook in v1? — No, attendance only.
17. Reports? — Daily, weekly, monthly, yearly and custom date range; export to Excel and PDF. Must be efficient on the free tier.
18. Alerts? — Students get them (not parents).

## Admin, legal, money
19. Consent? — In-app consent plus signed consent letters collected by Narendra Sir.
20. Data location rules? — None. Must stay within Indian law (DPDP Act 2023).
21. Distribution? — Download from a website (Android APK; iOS see F2). Placement Officer uses a web app. App name/branding: brainstorm, shortlist, ask Sir. No university IT involvement.
22. Budget? — None initially. Free tiers only.
23. Maintenance/costs after launch? — If it succeeds, Narendra Sir will ask the university to cover running costs.
