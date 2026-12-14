# Architecture

EyesOnRoad is a static, client-side application built with Vite and TypeScript, without a UI framework. One build produces two pages: the driver application (`index.html`) and the fleet dashboard (`dashboard/index.html`). Both share design tokens, DOM helpers, the Supabase client and database row types.

## Runtime overview

    Camera -> VisionRuntime -> DetectionPipeline -> DetectionEngine -> EscalationController
                                                          |
                                                  TripSession (persist)
                                                          |
                                            IndexedDB -> Outbox -> Supabase

### Camera

`CameraManager` enumerates devices, classifies each as front, rear or external, requests 640x480 at an ideal 24 frames per second (never above 30), and recovers from ended tracks and device changes with backoff. If the camera does not return within five seconds the session raises an alarm and records a `CAMERA_LOST` event.

### Vision

`VisionRuntime` owns the single video element and the vision backend. By default the backend is a classic Web Worker (`vision.worker.ts`) that runs the MediaPipe `FaceLandmarker` (landmarks, blendshapes, facial transformation matrix) and the `ObjectDetector` (EfficientDet-Lite0, cell phone). The page copies the current video frame into an `ImageBitmap` about 320 px wide with `createImageBitmap` and transfers it; the worker returns landmarks, the matrix, the needed blendshape scores and phone boxes as transferred typed arrays, and `FrameDecoder` turns them back into metrics on the main thread. The worker loads the WebAssembly files and models from the same self-hosted paths as the page, so the production policy (`worker-src 'self' blob:`) already allows it. Where Worker, OffscreenCanvas or createImageBitmap are missing, or the worker fails to start, the same models run on the main thread (`mainBackend.ts`, loaded on demand). A classic worker is used because MediaPipe loads its loader with `importScripts`, which module workers lack; under the Vite dev server the worker may therefore fall back to the main thread. The phone check runs at most every 700 ms. `metrics.ts` converts landmarks into eye aspect ratio, mouth aspect ratio, head yaw, pitch and roll, and gaze offset. `FrameScheduler` keeps one frame in flight: frames that arrive while the worker is busy are dropped, so latency never builds up, and analysis is capped at 15 frames per second. `frameQuality.ts` samples luminance once a second and measures it and variance to detect low light and a blocked lens. The GPU delegate is used when available, with CPU fallback.

### Detection

The engine is a pure state machine: it receives per-frame metrics with a timestamp and returns events. Thresholds are relative to the driver's calibration baseline (ten seconds of neutral driving posture) and scaled by sensitivity.

| Event | Rule at medium sensitivity |
| --- | --- |
| EYES_CLOSED | The eyes-closed decision (see below) holds for 1.8 s |
| MICROSLEEP | The eyes-closed decision holds continuously for 2.5 s |
| FATIGUE | PERCLOS over 60 s at 0.20 (level 1) or 0.30 (level 2) once 60 s of data exists, or three yawns in ten minutes |
| YAWN | Mouth opening above 0.6 for 1.5 s |
| HEAD_NOD | Head dropped 20 degrees below the baseline pitch for 1.5 s with the eyes closing or blinking (blink score 0.4 or more) for at least 0.4 s of it, or two quick drops and recoveries within 8 s |
| LOOK_AWAY | Yaw beyond 35 degrees or gaze off road for 3.5 s (level 1) or 6 s (level 2) |
| PHONE_USE | Phone visible for 2.5 s within a 4 s window |
| LOOKING_AT_PHONE | Eyes on the phone screen or a phone in the lap for 2.5 s (see below), level 2 |
| NO_FACE | No face for 5 s |
| CAMERA_BLOCKED | Dark uniform frame without a face for 3 s |
| LOW_LIGHT | Low luminance for 5 s, once per trip |
| DEVICE_REMOVED | Phone taken out of its stand, from the motion sensors (not frames; see below) |
| OFFLINE | No connection for at least 10 s during a trip (level 0, not from frames; see below) |

Low sensitivity multiplies durations by 1.4 and high by 0.7. A blink shorter than 400 ms is not an event. A fatigue score from 0 to 100 combines PERCLOS, yawn rate, event counts and blink rate deviation.

### Eyes closed

One decision, `readEyes` in `src/detection/eyes.ts`, feeds EYES_CLOSED, MICROSLEEP, PERCLOS and blink counting. `FaceMetrics.blink` is the mean of the `eyeBlinkLeft` and `eyeBlinkRight` blendshapes, and calibration stores the median open-eye value as `blinkOpen` (baseline version 4, so drivers recalibrate once). The eyes are closed when

- the blink score is at least `max(0.5, blinkOpen + 0.3)` and EAR is below 85 percent of the baseline EAR, or
- EAR alone is below 55 percent of the baseline EAR (this hard floor keeps working when no blendshapes are available).

While the eyes point 0.25 or more below the road baseline, the EAR-only branch is ignored unless the blink score also agrees: lowered lids from looking down at a screen reduce EAR without a blink. The thresholds are in `RULES` in `src/detection/config.ts`. Microsleep needs the decision to hold continuously. Below 10 frames per second a single open frame ends a closure, above it a 150 ms release hold absorbs noise. While LOOKING_AT_PHONE is active, EYES_CLOSED, MICROSLEEP, HEAD_NOD and LOOK_AWAY are held off and PERCLOS does not count those frames as closed.

Sign conventions: gazeV is positive upwards, so a high `eyeLookDown` score gives a negative gazeV and "gaze below the baseline" is a negative difference (the live monitor shows it as a positive amount). Head pitch from the transformation matrix is negative when the head tips down, so a drop is a negative difference from the baseline pitch. Both are fixed by tests in `src/vision/metrics.test.ts`.

### Looking at the phone

`readLookAtPhone` (`src/detection/lookAtPhone.ts`) is pure and classifies each frame as `no`, `screen` or `lap`. The baseline is the driver looking at the road, and the phone sits on the windscreen, usually to one side. Thresholds are in `LOOK_PHONE` in `src/detection/config.ts`.

- Screen: the face points almost straight into the camera (absolute yaw under 12 degrees and absolute pitch under 15 degrees, in camera terms) and the eyes are centred on it (absolute gazeH and gazeV under 0.2), while the road baseline is clearly off-axis (baseline yaw of 15 degrees or more, or a baseline gaze offset of 0.25 or more).
- Lap or hand: the eyes point down, that is the vertical gaze is 0.35 or more below the road baseline, or the head is tipped down (negative pitch) more than 20 degrees beyond the baseline together with a gaze drop of at least 0.15. Closed eyes, by the decision above, are excluded and stay with EYES_CLOSED. A driver who is awake and stares at the phone with lowered lids is looking at the phone, not asleep and not nodding. "Down" comes from the `eyeLookDown` blendshapes through gazeV; pitch only supports a gaze drop and never counts alone. When the phone object detector has the phone in view (PHONE_USE is active), a gaze drop of 0.15 is enough.
- The state must hold for 2.5 s (scaled by sensitivity, so a brief glance raises nothing) before LOOKING_AT_PHONE starts. It has an 8 s cooldown like LOOK_AWAY and is spoken as "Eyes on the road". While the state is not `no`, the look-away condition is held off, so one glance never raises both events.

Limitation: when the calibrated road view is near the camera axis, the phone is in the line of sight, and looking at its screen cannot be told apart from looking at the road. The screen case is then disabled. The engine reports this in its debug state (`lookPhoneScreenAvailable`), and the Looking at phone card says so. The lap case still works.

### Live status

While a trip runs, and in the live monitor for a signed-in driver, `LivePublisher` (`src/app/livePublisher.ts`) upserts one row in `public.live_status` every 2 s: the driver and company, the trip, a state (`driving`, `calibrating`, `paused`, `ended`), the start time, `updated_at` and a `readings` object built by the pure `buildLiveSnapshot` (`src/app/liveSnapshot.ts`). The readings hold the readouts the live monitor shows (fatigue score, open alerts, eyes and EAR, blink rate, PERCLOS, yaw and pitch from the baseline, gaze, looking at phone, phone seen, face, stand, light, frames per second, battery, the last five events) and stay under 2 KB. A write never blocks detection: a slow write makes the next tick skip, and a failed write is dropped. On the end of a trip the state becomes `ended`.

The dashboard Live tab reads the rows of the company with the signed-in user's session. `LiveFeed` combines a Supabase Realtime channel (`postgres_changes` on `live_status`, filtered by company) with a poll every 5 s, never lets an older row replace a newer one, and re-checks staleness every second: a row not updated for 15 s is not live. The channel is removed when the view is left.

### Connectivity

`ConnectivityTracker` (`src/app/connectivity.ts`) is pure. It follows the browser's online and offline events and the outcome of the live status writes (three failures in a row mean offline). A stretch of at least 10 s becomes one `OFFLINE` event (level 0) with its duration and the reason `browser` or `unreachable`; shorter ones are ignored. The trip also records `offline_ms`, `offline_periods` and `started_offline`. Everything goes through the normal outbox, so it reaches the server when the connection returns. The drive screen shows a small "Offline: live view unavailable" note.

### Stand detection

`MountMonitor` (`src/sensors/mount.ts`) is pure. It receives `accelerationIncludingGravity` samples (or, when a device reports none, `DeviceOrientation` angles converted to a gravity vector), isolates gravity with a low-pass filter (time constant 0.5 s) and measures the angle to a reference direction. The reference is the median of about one second of samples taken when a trip starts and again after every recalibration. The phone counts as removed when the angle stays above 30 degrees for 2 s, or when high-pass movement above 4 m/s^2 lasts 0.7 s (spikes under 150 ms are bridged) with an angle above 15 degrees. It clears after 3 s within 12 degrees, and a new removal is ignored for 30 s after that. Thresholds are in `MOUNT` in `src/detection/config.ts`. `TripSession` turns transitions into one `DEVICE_REMOVED` event per removal (level 2, with its duration, the angle and whether the face was lost at the same time as metrics). The alert is a banner and a short spoken message, with no siren. iOS needs `requestPermission()` inside a tap, so Start trip and the Live detection link ask for it; if it is denied or missing, the trip records `mountDetection: unavailable` on the device and the Live monitor Stand card says "Motion sensors not available". Webcam sessions skip the feature.

### Live monitor

`#/live` runs a `LiveSession` (camera, pipeline, engine, no storage or outbox) and `TripSession` can feed the same view. The pipeline's `onDebug` callback delivers a reused `DebugFrame` (metrics, landmarks, phone boxes, fps) each frame, and `engine.getDebugState()` returns a reused `EngineDebugState` (thresholds, timers, blink count and latch, yawn count). The engine stays pure and allocation free per frame. `MonitorPanel` renders cards at most about nine times a second, writes text only when it changed and latches short conditions; `OverlayRenderer` draws on a canvas each frame at display size with a pixel ratio of at most 2. Neither draws while out of view or while the page is in the background. The performance card reports worker inference time and main thread time separately.

### Alerts

`EscalationController` maps events to levels 1 to 3, with the rules held in `AlertPolicy`. Level 1 is a silent banner. Level 2 adds an alarm, a spoken warning, vibration and a flash. Level 3 is a siren with a large banner that does not block the screen; it is used only for a microsleep or for a second level 2 drowsiness alert within five minutes, and it stops by itself once the eyes are open and the face is forward for 1.5 s. A tap on the banner silences it for 30 s. Each type stays quiet for 30 s after its alert ends, only one audible alert is allowed per 10 s (a microsleep is exempt), and each type is spoken at most once per minute. Output is synthesised with Web Audio (no audio files), speech synthesis and vibration where supported. The audio context is unlocked by the tap that starts the trip.

### Trip session and platform safeguards

`TripSession` wires the pipeline, alerts and storage. It requests a screen wake lock and re-acquires it on visibility change. When the page is hidden it records `TAMPER_APP_HIDDEN`, shows a resume prompt on return and sends a notification if permitted. `AdaptiveQuality` drops from 15 to 10 analysed frames per second and 480p when processing is slow or the battery is low and not charging.

### Storage and synchronisation

IndexedDB (via `idb`) holds settings, the baseline, trips, events and an outbox. Trips and events are written locally first. The outbox sends rows to Supabase with client-generated identifiers, so each send is idempotent. Rules:

- A trip is sent before its events. A false alarm update is sent after its event.
- Failures retry with exponential backoff and jitter. A duplicate key counts as success. Malformed rows are discarded.
- The queue is cleared when a different account signs in or the driver signs out.

### Backend

Supabase provides authentication, Postgres and row level security. Tables: `companies`, `profiles`, `trips`, `events`. Remote procedures `create_company`, `join_company` and `set_member_role` change membership. See `supabase/migrations`.

### Dashboard

The dashboard is hash-routed vanilla TypeScript. Data access goes through `FleetApi`, which issues paginated, capped queries using the signed-in user's session; row level security decides what returns. `FleetData` caches range queries for a minute. Metrics are pure functions in `dashboard/src/analytics`. Charts are hand-built SVG with titles, descriptions and hidden data tables. Dynamic text reaches the DOM only through `textContent` and text nodes.

### Service worker

`vite-plugin-pwa` precaches the shell, models and WebAssembly. Navigation fallback serves `index.html` except under `/dashboard`.
