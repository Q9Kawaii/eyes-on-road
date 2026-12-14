# Testing

## Unit tests

    npm test

Vitest covers the pure logic: metrics, calibration, PERCLOS, the detection engine, escalation, the outbox (retry, ordering, duplicate handling, false alarm updates), storage with an in-memory IndexedDB, routing, and the dashboard analytics (metrics, risk score, CSV, pagination, timeline layout, sorting). Run `npm run typecheck` as well; the project uses strict TypeScript.

## End-to-end tests with a fake camera

    npx playwright install chromium
    npm run test:e2e

The script builds the application, serves `dist` with `vite preview` and runs Chromium with `--use-fake-ui-for-media-stream` and `--use-fake-device-for-media-stream`, so camera permission is granted and the camera delivers a synthetic test pattern. The tests cover consent to camera setup, the dashboard sign in page and the in-app browser warning. They are skipped with a message if Chromium is not installed.

To feed a recorded face instead of the test pattern, place a `.y4m` video in `tests/fixtures`. The configuration passes it with `--use-file-for-media-stream`. Fixture videos are ignored by git because they are large. Convert with `ffmpeg -i clip.mp4 -pix_fmt yuv420p -vf scale=640:480 -r 30 clip.y4m`.

## Manual in-car checklist

Run with a second person driving or with the vehicle parked and running, never while operating the vehicle.

1. Open the application in a regular browser (not an in-app browser). Accept consent. Confirm the camera preview shows the face.
2. Check every placement item turns to OK at the intended mounting position, in daylight and at dusk.
3. Run Test alarm. Confirm the tone is audible over engine and road noise.
4. Calibrate. Look ahead naturally for ten seconds.
5. Close the eyes for two seconds. Expect a level 2 alert, then a microsleep alarm.
6. Yawn widely for two seconds. Expect a yawn event.
7. Nod the head forward. Expect a head nod event.
8. Look to the side for three seconds. Expect a look away event.
9. Hold a phone in front of the camera for two seconds. Expect a phone use event.
10. Cover the lens. Expect a camera blocked event.
11. Switch to another app for ten seconds, then return. Expect a tamper event and a resume prompt.
12. Unplug a USB webcam. Expect reconnection attempts and an alarm after five seconds.
13. Enable airplane mode, finish a trip, disable it. Confirm the trip syncs.
14. Report an alert as a false alarm. Confirm it shows on the dashboard trip timeline.
15. Repeat with sunglasses, glasses, a cap and a face mask and note what fails.
16. Run for 30 minutes. Note battery use, heat and whether the screen stayed on.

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
