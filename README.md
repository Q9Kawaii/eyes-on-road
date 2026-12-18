# EyesOnRoad

EyesOnRoad is a driver drowsiness and distraction monitor. It runs in the browser as an installable web application on a phone in a dashboard stand, or on any computer, Raspberry Pi or head unit with a USB webcam. All video analysis happens on the device. Only alert events, trip summary figures and, while a trip runs, a small live readout (numbers only, never video or images) are synchronised to an optional fleet dashboard.

Live application: https://eyes-on-road.vercel.app
Fleet dashboard: https://eyes-on-road.vercel.app/dashboard

EyesOnRoad is an assistive tool. It can miss warning signs and it can raise false alarms. It does not replace the attention or judgement of the driver.

## Screenshots

The interface is light with a faint blue tint. The drive screen follows the device dark mode at night, or can be set to Auto, Light or Dim in Settings.

| Driver home | Setup | Drive | Drive, dim |
| --- | --- | --- | --- |
| ![Driver home](docs/screenshots/driver-home.png) | ![Camera setup](docs/screenshots/driver-setup.png) | ![Drive screen](docs/screenshots/drive-light.png) | ![Drive screen, dim theme](docs/screenshots/drive-dim.png) |

![Live detection monitor](docs/screenshots/live-monitor.png)

![Fleet dashboard overview](docs/screenshots/dashboard-overview.png)

![Fleet dashboard sign in](docs/screenshots/dashboard-sign-in.png)

The screenshots are produced by `scripts/screenshots.mjs` against a production build. The dashboard images use mocked data.

## Features

- Detection of closed eyes, microsleeps, rising fatigue (PERCLOS), yawning, head nodding, looking away, phone use, a missing face and a blocked camera.
- Per-driver calibration, so thresholds are relative to the driver's own open-eye and head-pose baseline. Three sensitivity levels, set per driver by the employer. Gaze is measured relative to the calibration, so an off-centre windscreen mount works. Drivers can recalibrate at any time from Home, Settings or the drive screen after moving the phone or changing glasses or seat, and can clear the calibration in Settings.
- Calm alerts: level 1 is a silent banner, level 2 adds a tone, a spoken warning and vibration, and level 3 is a siren with a large banner that never blocks the screen and stops by itself once the driver's eyes are open and face is forward.
- Works offline after the first load. Models and WebAssembly files are served from the application itself.
- Phone-in-stand detection: on a phone, the motion sensors notice when the phone is taken out of its windscreen stand during a trip. It is logged as "Phone removed from stand" with its duration, and the driver hears a short "Put the phone back in the stand" without a siren. Road vibration, braking and turns do not trigger it. It needs motion sensor access (iOS asks when the trip starts) and is off for webcams.
- Looking at the phone: a separate "Looking at phone" alert when the driver's eyes are on the mounted screen or on a phone in the lap or hand, spoken as "Eyes on the road". It is not also reported as looking away. The mounted-screen case needs a calibration where the road view is clearly off the camera axis, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#looking-at-the-phone).
- Live view for employers: while a trip runs, or the live monitor with a signed-in driver, the phone writes a small status row every two seconds, and the dashboard Live tab shows the same detector cards updating in real time. It carries detector readouts only, never video or images, and stops when the trip ends.
- Offline logging: stretches of at least 10 seconds without a connection are recorded on the trip and sent when the connection returns. The dashboard shows the share of trip time offline and flags drivers who are often offline.
- Safeguards for real use: screen wake lock, camera recovery, adaptive frame rate, tamper events when the page is hidden.
- Driver feedback: an alert can be reported as a false alarm, locally and on the dashboard.
- Fleet dashboard for employers and managers: KPIs, trends, event breakdown, driver table with a risk badge, trip timelines, driver account management and team roles.
- Smooth on mid-range phones: the vision models run in a Web Worker on downscaled frames, at most 15 frames a second, so the interface stays responsive while the camera is on.
- Live detection monitor (`#/live`) for demonstrations: a large camera preview with an overlay of eye contours, mouth, head direction and phone boxes, a status card per detector with live numbers, and a live event log. Nothing on it is saved. For a signed-in driver it shares the live readouts (no video) with the dashboard while it runs. The same panel can be shown during a trip.
- Consent screen, local data export and deletion.

## Detection rules

Defaults at medium sensitivity. Low sensitivity multiplies durations by 1.4 and high by 0.7. The values live in `src/detection/config.ts`.

| Event | Rule | Level |
| --- | --- | --- |
| EYES_CLOSED | Eyes below 75 percent of the open-eye baseline for 1.8 s | 2 |
| MICROSLEEP | Eyes closed for 2.5 s | 3 |
| FATIGUE | PERCLOS 0.20 (level 1) or 0.30 (level 2), judged after 60 s of data; or three yawns in ten minutes | 1 or 2 |
| HEAD_NOD | Pitch 20 degrees from baseline for 1.5 s | 2 |
| LOOK_AWAY | Yaw beyond 35 degrees, or gaze off the road, for 3.5 s (level 1) or 6 s (level 2) | 1 or 2 |
| PHONE_USE | Phone seen for at least 2.5 s inside a 4 s window | 2 |
| LOOKING_AT_PHONE | Eyes on the phone for 1.5 s: face and eyes toward the camera while the calibrated road view is clearly off-axis (screen), or gaze 0.35 below the road view or head pitch beyond 20 degrees with a smaller gaze drop (lap). Not with closed eyes. Replaces LOOK_AWAY for the same glance | 2 |
| NO_FACE | No face for 5 s | 1 |
| CAMERA_BLOCKED | Dark, uniform frame without a face for 3 s | 1 |
| LOW_LIGHT | Low luminance for 5 s, once per trip | 1 |
| OFFLINE | A stretch of at least 10 s without a connection, recorded on the trip with its duration and reason (browser or unreachable). Informational, no alert | 0 |
| DEVICE_REMOVED | The phone is taken out of its stand: gravity direction more than 30 degrees from the orientation after calibration for 2 s, or handling (strong movement for 0.7 s with a tilt over 15 degrees). Clears after 3 s within 12 degrees | 2, quiet |

Alert rules: level 1 never makes a sound, speaks or vibrates. Voice starts at level 2 and is limited to once per minute per type. After an alert ends, the same type stays quiet for 30 s, and only one audible alert is allowed per 10 s, except for a microsleep. Level 3 is used only for a microsleep or for two level 2 drowsiness alerts within five minutes. A tap on the level 3 banner silences the siren for 30 s.

## Roles and sign in

Accounts are created by administrators. There is no public sign up.

| Role | Created by | Signs in with | Can do |
| --- | --- | --- | --- |
| Platform owner | Listed in `platform_admins` in the database | Email and password, Google, or an email link | Creates companies, activates and deactivates them, adds employers, sees every company |
| Employer (`admin`) | Platform owner | Email and password, Google, or an email link | Sees the company, adds managers and drivers, changes roles |
| Manager | Employer | Email and password, Google, or an email link | Sees the company, adds drivers |
| Driver | Employer or manager | Company code, Driver ID and PIN in the driver app | Records trips. Sees only their own data |

A person who signs in with Google or an email link and has no company sees "This account has no access yet" until an administrator adds them. Account management runs in the `manage-users` edge function, see [supabase/functions/manage-users](supabase/functions/manage-users/README.md). Enabling Google is described in [docs/GOOGLE_SIGN_IN.md](docs/GOOGLE_SIGN_IN.md).

## How it works

```mermaid
flowchart LR
  Camera[Camera frames] --> Vision[Face landmarks and phone detection]
  Vision --> Metrics[Eye, mouth, head and gaze metrics]
  Metrics --> Engine[Detection engine and calibration]
  Engine --> Alerts[Alarm, voice, vibration, flash]
  Engine --> Store[(IndexedDB: trips, events, outbox)]
  Store --> Outbox[Outbox with retry]
  Outbox -->|events and summaries only| Backend[(Supabase with row level security)]
  Backend --> Dashboard[Fleet dashboard]
```

Frames never leave the vision stage. The engine receives numbers, not images. The one exception is the opt-in live picture, which is cut from the camera video outside the engine. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quick start

Requirements: Node.js 22 or newer.

    npm install
    cp .env.example .env     # required for drivers to sign in (Supabase URL and public key)
    npm run dev

The first run downloads the MediaPipe models from Google's official storage and copies the WebAssembly runtime into `public/`. Open the printed address on a device with a camera. Camera access requires HTTPS or `localhost`.

Using the app: a driver signs in first, with the company code, Driver ID and PIN from the employer. Without a sign-in no other screen opens, and staff or deactivated accounts are refused. After the consent screen, Home has the Start trip button, and a bottom bar leads to Live detection, Trip history and Settings (it is hidden on the drive and calibration screens). Alert settings (sensitivity, spoken warnings, volume, vibration) are set per driver by the employer in the fleet dashboard. The app reads them at sign in, at start and before each trip, keeps the last values for offline use, and shows them read-only in Settings. Settings also has Sign out.

Install: on Home the Install app button sits in a slim row above the bottom bar; on other screens it is in the page footer. It opens the browser's install prompt when one is available, and otherwise shows the steps for the current browser (Chrome, Samsung Internet, Safari, desktop Chrome or Edge). The button disappears once the app is installed.

To try it on a phone, deploy a preview build or use a tunnel that provides HTTPS.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL. |
| `VITE_SUPABASE_ANON_KEY` | Supabase public (anon or publishable) key. |

Both are optional. Without them the driver application runs in local-only mode and the dashboard shows that no backend is connected. Only the public key belongs in the client. Access control is enforced by row level security. Apply the SQL files in `supabase/migrations` in order and deploy the `manage-users` function.

## Deploy

The project deploys to Vercel as a static Vite build.

1. Import the repository in Vercel. The framework preset is Vite.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. If you use your own Supabase project, update the host in the `connect-src` directive in `vercel.json`.
4. Push to `main`. `vercel.json` provides the security headers and rewrites `/dashboard` to the dashboard page.

## Project structure

    src/            Driver application
      app/          Entry point, router, state store, trip session
      camera/       Device selection and recovery
      vision/       Vision worker, landmarks, phone detection, metrics, frame quality
      detection/    Calibration, PERCLOS, engine, fatigue score
      alerts/       Alarm, voice, haptics, flash, escalation
      storage/      IndexedDB schema and access
      sync/         Supabase client, authentication, outbox
      platform/     Wake lock, battery, performance, visibility, in-app browser detection
      ui/           Screens
      shared/       Types and helpers shared with the dashboard
    dashboard/      Fleet dashboard (separate page, same build)
    supabase/       SQL migrations and the manage-users edge function
    scripts/        Model download, icon generation
    tests/e2e/      Browser tests
    docs/           Documentation

## Testing

    npm run typecheck
    npm test             # unit tests
    npm run test:e2e     # builds, then runs Chromium with a fake camera

See [docs/TESTING.md](docs/TESTING.md) for the in-car checklist and the plan for evaluating accuracy on public datasets.

## Privacy

- Video is analysed in memory on the device and never uploaded. Only if an employer turns on live pictures for a driver, one small low-quality still picture is sent every 5 seconds during a trip; only the latest is kept, it is deleted when the trip ends, and the drive screen says so while it happens. See [docs/SECURITY.md](docs/SECURITY.md).
- Local storage holds settings, the calibration baseline, trip summaries and event records.
- Drivers must sign in, so event records and trip summaries are sent to that company's employer and managers. Drivers see only their own data.
- The Settings screen exports or deletes all local data.

Details are in [docs/SECURITY.md](docs/SECURITY.md).

## Limitations

- Accuracy depends on lighting, camera placement, glasses and sunglasses. Ordinary cameras struggle at night without a light on the face.
- A browser cannot run reliably in the background. If the page is hidden, monitoring stops and the app records a tamper event.
- Thresholds are based on published ranges and have not been validated on a large driving dataset. See the evaluation plan.
- Phone detection uses a small general object model and can miss a phone held low or out of view.
- iOS has no vibration API.

## Roadmap

- Offline evaluation tool against public datasets, with reported precision and recall per event type.
- Optional second camera for road-facing context.
- Per-company thresholds and alert policies.
- Push notifications and email digests for managers.
- Native wrapper for stricter background execution.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).
