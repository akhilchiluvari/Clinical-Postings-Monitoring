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
3. Tap **Start test**. A "Location test is running" notification should appear.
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
| | | | | | | | |

## If a brand fails
In order: re-check the brand's extra steps; try a shorter reading interval; then evaluate the paid Transistorsoft background-geolocation library (D13 fallback). Record the outcome in DECISIONS.md.
