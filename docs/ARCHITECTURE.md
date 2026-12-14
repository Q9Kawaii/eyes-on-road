# Architecture

EyesOnRoad is a static, client-side application built with Vite and TypeScript, without a UI framework. One build produces two pages: the driver application (`index.html`) and the fleet dashboard (`dashboard/index.html`). Both share design tokens, DOM helpers, the Supabase client and database row types.

## Runtime overview

    Camera -> VisionRuntime -> DetectionPipeline -> DetectionEngine -> EscalationController
                                                          |
                                                  TripSession (persist)
                                                          |
                                            IndexedDB -> Outbox -> Supabase

### Camera

`CameraManager` enumerates devices, classifies each as front, rear or external, requests 640x480 at 30 frames per second, and recovers from ended tracks and device changes with backoff. If the camera does not return within five seconds the session raises an alarm and records a `CAMERA_LOST` event.

### Vision

`VisionRuntime` owns the single video element and the models. MediaPipe `FaceLandmarker` provides landmarks, blendshapes and the facial transformation matrix. `ObjectDetector` (EfficientDet-Lite0) looks for a cell phone on about every fifth frame. `metrics.ts` converts landmarks into eye aspect ratio, mouth aspect ratio, head yaw, pitch and roll, and gaze offset. `frameQuality.ts` measures luminance and variance to detect low light and a blocked lens. The GPU delegate is used when available, with CPU fallback.

### Detection

The engine is a pure state machine: it receives per-frame metrics with a timestamp and returns events. Thresholds are relative to the driver's calibration baseline (ten seconds of neutral driving posture) and scaled by sensitivity.

| Event | Rule at medium sensitivity |
| --- | --- |
| EYES_CLOSED | Eye aspect ratio below 75 percent of baseline for 1.2 s |
| MICROSLEEP | Eyes closed for 2.0 s |
| FATIGUE | PERCLOS over 60 s at 0.15 (level 1) or 0.25 (level 2), or three yawns in ten minutes |
| YAWN | Mouth opening above 0.6 for 1.5 s |
| HEAD_NOD | Pitch 15 degrees below baseline for 1 s |
| LOOK_AWAY | Yaw beyond 30 degrees or gaze off road for 2.5 s |
| PHONE_USE | Phone visible for 1.5 s within a 3 s window |
| NO_FACE / CAMERA_BLOCKED | No face for 3 s, with or without a dark uniform frame |
| LOW_LIGHT | Low luminance for 5 s (informational) |

Low sensitivity multiplies durations by 1.4 and high by 0.7. A blink shorter than 400 ms is not an event. A fatigue score from 0 to 100 combines PERCLOS, yawn rate, event counts and blink rate deviation.

### Live monitor

`#/live` runs a `LiveSession` (camera, pipeline, engine, no storage or outbox) and `TripSession` can feed the same view. The pipeline's `onDebug` callback delivers a reused `DebugFrame` (metrics, landmarks, phone boxes, fps) each frame, and `engine.getDebugState()` returns a reused `EngineDebugState` (thresholds, timers, blink count and latch, yawn count). The engine stays pure and allocation free per frame. `MonitorPanel` renders cards at about 15 Hz and latches short conditions; `OverlayRenderer` draws on a canvas each frame.

### Alerts

`EscalationController` maps events to levels 1 to 3. Levels rise when a condition persists or repeats within two minutes. Level 3 latches until the driver acknowledges. Output is synthesised with Web Audio (no audio files), speech synthesis, vibration where supported and a full-screen flash. The audio context is unlocked by the tap that starts the trip.

### Trip session and platform safeguards

`TripSession` wires the pipeline, alerts and storage. It requests a screen wake lock and re-acquires it on visibility change. When the page is hidden it records `TAMPER_APP_HIDDEN`, shows a resume prompt on return and sends a notification if permitted. `AdaptiveQuality` drops to 15 frames per second and 480p when processing is slow or the battery is low and not charging.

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
