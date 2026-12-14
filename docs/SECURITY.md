# Security and privacy

## Assets and threats

| Asset | Threat | Control |
| --- | --- | --- |
| Driver video | Capture or transmission | Frames are processed in memory and never stored or sent. No code path serialises image data. |
| Driver identity and events | Another company or driver reads them | Row level security on every table |
| Fleet data integrity | A driver forges rows for another driver or company | Insert and update policies require `driver_id = auth.uid()` and the caller's company |
| Roles | A user promotes themselves | Role and company columns are not updatable by users. Changes go through procedures that check the caller |
| The page | Script injection | Strict Content Security Policy, text-only DOM construction |
| Alerts | A driver silences monitoring | Page-hidden and camera-loss events are recorded and synchronised |

Out of scope: a driver who deliberately blocks the lens, covers the face or powers the device off cannot be fully prevented in software. The system records and reports such events where it can.

## Row level security

All tables have row level security enabled.

- `profiles`: a user reads their own row. Admins and managers also read rows in their company. Users may update only `full_name`, enforced by column grants.
- `companies`: members read their own company only.
- `trips` and `events`: drivers insert and update only rows with their own `driver_id` and their company. Admins and managers read all rows of their company. Drivers read their own.
- Drivers may update only the `false_alarm` column of their own events.
- Helper functions `my_company_id()` and `my_role()` are `security definer` with a fixed `search_path`, and are not callable by anonymous users.
- Procedures `create_company`, `join_company` and `set_member_role` are `security definer`, check `auth.uid()`, and are granted to authenticated users only. Only an admin may change roles, and not their own.

The client uses only the public key. No service key is shipped.

## Content Security Policy and headers

`vercel.json` sets:

- `default-src 'self'`; `script-src 'self' 'wasm-unsafe-eval'` (required by MediaPipe WebAssembly); `style-src 'self'` (no inline styles).
- `connect-src` limited to the application and the Supabase host.
- `worker-src 'self' blob:`; `object-src 'none'`; `frame-ancestors 'none'`; `base-uri 'self'`.
- `Permissions-Policy: camera=(self)` with microphone, geolocation, payment and USB disabled.
- `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and HSTS.

Because inline styles are blocked, the code sets presentation through classes and attributes only.

## Data minimisation

Synchronised data: trip start and end, source (phone or webcam), device label, fatigue figures, alert counts, and per event the type, level, time, duration and a few small numeric metrics. Not synchronised: images, video, landmarks, location, audio.

Location is not collected. The dashboard shows no distance or route.

## Consent

The driver sees a consent screen before the camera starts. It explains what is measured, where data goes and the safety limits. Consent is stored with a timestamp and version and is requested again when the version changes. Settings lets the driver export and delete local data. Employers using the system should also meet their own legal obligations on workplace monitoring, notice and retention.

## Reporting a vulnerability

Open a private security advisory on the repository, or contact the maintainer directly. Please do not file public issues for vulnerabilities.
