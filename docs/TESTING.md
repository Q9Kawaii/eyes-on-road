# Testing

## Unit tests

    npm test

Vitest covers the pure logic: the wake lock retry logic with fake browser pieces, the possible-call inference, the background cause guess, the offline reason guess, the keepalive requests, the live picture quality stepping and schedule, the update check and repair, metrics, calibration, PERCLOS, the detection engine, escalation, the outbox (retry, ordering, duplicate handling, false alarm updates), storage with an in-memory IndexedDB, routing, and the dashboard analytics (metrics, risk score, CSV, pagination, timeline layout, sorting). Run `npm run typecheck` as well; the project uses strict TypeScript.

## End-to-end tests with a fake camera

    npx playwright install chromium
    npm run test:e2e

The script builds the application, serves `dist` with `vite preview` and runs Chromium with `--use-fake-ui-for-media-stream` and `--use-fake-device-for-media-stream`, so camera permission is granted and the camera delivers a synthetic test pattern. The tests cover consent to camera setup (consent version 3), the dashboard sign in page, the in-app browser warning and the live monitor (every detector card renders over the fake camera). They are skipped with a message if Chromium is not installed.

To feed a recorded face instead of the test pattern, place a `.y4m` video in `tests/fixtures`. The configuration passes it with `--use-file-for-media-stream`. Fixture videos are ignored by git because they are large. Convert with `ffmpeg -i clip.mp4 -pix_fmt yuv420p -vf scale=640:480 -r 30 clip.y4m`.

## Demonstrating the detectors with the live monitor

Open the home screen and choose Live detection monitor (or go to `#/live`). It runs the camera, the models and the detection engine exactly as a trip does, but saves nothing. For a signed-in driver it publishes the live readouts (no video) to the fleet dashboard while it runs, like a trip does. If a calibration is stored it is used; otherwise a 10 second calibration runs first and applies to this screen only. Use Recalibrate when a different person sits in front of the camera.

On a laptop or in landscape the preview is on the left and the detector cards on the right. On a portrait phone the preview is on top with two columns of cards below. The Sound switch (on by default) plays the alarm for level 2 and above events; level 1 shows only a small silent hint. The same cooldowns apply as in a trip: after an alert ends, its type stays quiet for 30 s, and only one audible alert sounds per 10 s, except for a microsleep. The event log still records every detection. The Overlay switch hides the drawing on the preview.

Suggested demonstration, one detector at a time:

1. Blink normally. Each blink lights BLINK for at least 0.4 s, raises the blink count and shows as a dip below the dashed threshold in the 10 second graph. Eyes shows CLOSED for the same minimum time and the thin marker on the microsleep bars keeps the longest recent closure.
2. Close the eyes for about 2 s, then 3 s. The microsleep bars fill toward 1.8 s and 2.5 s and the events appear in the log with level and duration.
3. Open the mouth wide for 2 s. The mouth outline turns amber, the yawn timer runs and a Yawn row is logged.
4. Turn the head to the side for 4 s (Looking away; the second level appears after 6 s) and nod forward for 2 s (Head pose). The arrow on the preview follows the face direction.
5. Hold a phone in view for 3 s. A red box with its score is drawn, and Phone use fills toward 2.5 s. The phone is checked about every 700 ms, so the box updates less often than the other overlays.
6. Cover the lens (Camera quality, Face presence) and dim the room (Low light).

Status lights are grey when idle, green when fine, amber while a condition builds and red once it triggers. Short conditions stay lit for at least 0.4 s. Cards refresh about 9 times per second. The Performance card shows the frame rate, the time spent in the vision worker and on the main thread separately, dropped frames, the quality profile and whether the GPU or CPU delegate is in use. The panel can also be shown during a trip with Show monitor on the drive screen.

## Manual in-car checklist

Run with a second person driving or with the vehicle parked and running, never while operating the vehicle.

1. Open the application in a regular browser (not an in-app browser). Accept consent. Confirm the camera preview shows the face.
2. Check every placement item turns to OK at the intended mounting position, in daylight and at dusk.
3. Run Test alarm. Confirm the tone is audible over engine and road noise.
4. Calibrate. Mount the phone where it will stay, then look at the road ahead, not at the phone, for ten seconds. To redo it later use Recalibrate on Home, Recalibrate now in Settings, or Recalibrate on the drive screen (shown only while no alert is active); cancelling keeps the old calibration. Clear calibration in Settings makes the next trip calibrate fresh.
5. Close the eyes for three seconds. Expect a level 2 alert at 1.8 s, then the siren and the top banner at 2.5 s. Open the eyes and face forward: the siren stops after 1.5 s. Tap the banner during a siren to silence it for 30 s.
6. Yawn widely for two seconds. Expect a yawn event.
7. Nod the head forward. Expect a head nod event.
8. Look to the side for four seconds. Expect a silent look away hint.
9. Hold a phone in front of the camera for three seconds. Expect a phone use event.
10. Cover the lens. Expect a camera blocked event.
11. Switch to another app for ten seconds, then return. Expect a tamper event and a resume prompt.
12. Unplug a USB webcam. Expect reconnection attempts and an alarm after five seconds.
13. Enable airplane mode, finish a trip, disable it. Confirm the trip syncs.
14. Report an alert as a false alarm. Confirm it shows on the dashboard trip timeline.
15. Repeat with sunglasses, glasses, a cap and a face mask and note what fails.
16. Run for 30 minutes. Note battery use, heat and whether the screen stayed on.
17. Screen: start a trip and leave the phone untouched for longer than its screen timeout, with and without battery saver. The screen must stay on. If it does not, the drive screen must show the persistent screen warning, and the next event for the hidden period should read `wakeLock` 0 and `cause` `screen_off`.
18. App state: press the power button, then switch to another app, then pull the notification shade. Each should give an App in background event with a plausible `cause`, and the dashboard live state should read background within a few seconds. Close the app from the task switcher during a trip: the live state should read closed, and the next start should add an App closed event to that trip.
19. Possible phone call (only a real phone can show this): receive a call during a trip, with the app in front and with the call screen taking over. Expect a Possible phone call event with the signals seen. Short camera glitches under 2 s must not create one. Without a call, switching apps or locking the screen must not create one.
20. Offline: turn on airplane mode for 20 s, then repeat in a weak coverage area and with the app in the background. Compare the `reason` in the No connection event (best guess).
21. Updates: in Settings use Check for updates after deploying a new build and then Update now; use Repair and reload and confirm trips and the sign-in are still there. During a trip the buttons must be disabled.
22. Live pictures: switch the setting on for a test driver in the dashboard. During a trip the drive screen must show the live picture notice and the dashboard must show a new picture about every 5 s. After the trip ends, switch to another app, and when the setting is switched off, the picture must disappear.

## Dataset evaluation plan

Goal: report precision and recall for eyes closed, microsleep, yawning, head nodding, looking away and phone use, and calibrate thresholds.

Approach:

1. Write an offline runner that decodes dataset videos frame by frame, feeds the same landmark pipeline and engine, and writes predicted events with timestamps. No dataset frames are stored in the repository or the application.
2. Map each dataset's labels to the event types and compare at the event level with a tolerance of one second.
3. Report per dataset and per condition (lighting, glasses). Tune sensitivity multipliers on a development split, then report on a held-out split.

Candidate datasets. Check each licence before use, and do not redistribute any data.

| Dataset | Content | Licence caveats |
| --- | --- | --- |
| UTA-RLDD | Real-life drowsiness videos with three alertness levels | Research use. Request access and follow the terms. Participants' faces: do not publish frames. |
| YawDD | Yawning while driving, with and without talking | Research use under the dataset terms. Citation required. |
| NTHU-DDD | Driver drowsiness with eye, mouth and head labels, including night scenes | Access by agreement for research. Commercial use is not granted by default. |
| DMD (Driver Monitoring Dataset) | Distraction, drowsiness and hands-on-wheel with multiple cameras | Published by an academic group under a restricted licence. Read the terms. |

Treat all of them as non-commercial research data unless the owners state otherwise. Results reported from them should say so.

## Continuous integration

GitHub Actions runs install, typecheck, unit tests and build on every push and pull request. The end-to-end tests are run locally because they need a browser and the downloaded models.
