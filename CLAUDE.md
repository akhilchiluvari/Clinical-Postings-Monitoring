# CLAUDE.md

Working rules for the coding agent on this repo. Project overview: [README.md](./README.md).

## Before you build
- Read [DECISIONS.md](./DECISIONS.md) before choosing a library, pattern or architecture. Don't introduce a competing approach; if one is needed, propose a change to DECISIONS.md first.
- **Proposed** decisions aren't final — confirm with Akhil before building on one in a way that's hard to undo.
- Check [OPEN_QUESTIONS.md](./OPEN_QUESTIONS.md). Don't invent client facts (hospital names, coordinates, shift times, headcounts, the exact attendance rule). Use clearly labelled placeholders and make them configurable.

## While building
- Attendance results are computed on the server from raw evidence; never trust a client-computed result (D7).
- Track location only during scheduled shifts (D9).
- Android first; keep code cross-platform and don't use Android-only APIs without a fallback note (D2).
- Expo development builds, not Expo Go (D3).

## Keeping context current
- When a decision is made or changed, update DECISIONS.md in the same change, with date and reason.
- When the client answers a question, record it in OPEN_QUESTIONS.md.
- Keep README.md's "Status" line accurate.
