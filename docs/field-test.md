# Background location field test

**Question it answers:** does the app keep recording location for a whole shift, with the screen locked, on the cheap Android phones students actually carry? Everything else depends on this (DECISIONS D13).

The test app is `apps/mobile` in its current state: one screen, no backend. Readings are stored on the phone only and leave it only if the tester taps **Share results**.

## Phones to test
At least one of each, ideally the oldest/cheapest models students use:
- Xiaomi / Redmi / POCO
- Vivo or iQOO
- Oppo or Realme
- Samsung (usually well-behaved — a baseline)
- Any stock-Android phone (Pixel, Motorola, Nokia) — the best case

## Install
1. Copy `apps/mobile/dist/location-test.apk` to the phone (WhatsApp to yourself, USB, or Drive).
2. Open it and allow "Install unknown apps" for the app you opened it from.
3. Open **Location Test**.

## Run one test
1. **Phone setup** card: fix every warning shown.
   - Location access must be **Allow all the time**.
   - Tap **Battery settings** and allow the app to ignore battery optimisation.
   - Tap **Extra steps for this brand** and follow the page for that phone (autostart, "no restrictions", lock in recents).
2. Stand inside the test location and tap **Use my current location**. Leave radius 100 m and readings every 60 s.
3. Tap **Start test**. Allow notifications if asked (Android 13+). A "Location test is running" notification should appear.
4. Lock the phone and use it normally for **at least 6 hours**. Walk outside the boundary at least once for 10+ minutes, and note when.
5. Open the app, check **Results**, tap **Share results** and send the text to Akhil. Then **Stop test**.

Repeat a second time on each brand, but **swipe the app away from recent apps** right after starting — this is what many students will do.

## What counts as a pass
| Check | Pass |
| --- | --- |
| Readings | at least 90% of the expected count |
| Longest silence | under 10 minutes |
| Geofence events | an exit and an enter logged around the walk outside |
| Inside boundary % | roughly matches the time actually spent inside |
| Battery | under ~10% extra drain over 6 hours |

## Record results here
| Date | Phone (brand, model, Android version) | Swiped away? | Readings % | Longest silence | Geofence events OK? | Battery drop | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-05 | OnePlus Nord 2 (DN2101), Android 13 | No (12 min, screen off, forced deep doze over adb) | 118% (13 of ~11) | 1 min | enter logged; no walk-out yet | n/a (USB) | Indoors, still. Median accuracy 56 m; 94.9% inside a 100 m circle. Battery optimisation off. |
| 2026-12-05 | OnePlus Nord 2 (DN2101), Android 13 | Yes, then 6 min forced deep doze | 111% (20 of ~18 total) | 1 min | — | n/a (USB) | Process and foreground service survived the swipe. Short adb test only: still needs a real 6-hour unplugged run with a walk outside. Found: app did not ask for notification permission (fixed in code, not yet in the APK). |
| 2026-12-05 | OnePlus Nord 2 (DN2101), Android 13 | Continuation of the run above, on USB | 46 readings in 40 min | 1 min | — | n/a (USB) | Run was stopped with the Stop button at 12:30. Found: after a stop, the results screen kept counting expected readings up to "now" (showed "46 of ~1711", "silent 27 h") — fixed 2026-12-06 so reports end at the stop time. |
| | | | | | | | |

## If a brand fails
In order: re-check the brand's extra steps; try a shorter reading interval; then evaluate the paid Transistorsoft background-geolocation library (D13 fallback). Record the outcome in DECISIONS.md.
