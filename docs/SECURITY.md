# Security and privacy

## Assets and threats

| Asset | Threat | Control |
| --- | --- | --- |
| Driver video | Capture or transmission | Frames are processed in memory and never stored or uploaded. The only image code path is the opt-in live picture, described below. |
| Live picture | A still of the driver seen by the wrong people, or kept | Off unless staff switch it on per driver. Only the latest one is kept and it is deleted at trip end. Row level security, a driver indicator and a consent text, see below |
| Driver identity and events | Another company or driver reads them | Row level security on every table |
| Fleet data integrity | A driver forges rows for another driver or company | Insert and update policies require `driver_id = auth.uid()` and the caller's company |
| Roles | A user promotes themselves | Role and company columns are not updatable by users. Changes go through procedures that check the caller |
| Accounts | Anyone creates accounts or joins a company | No public sign up for drivers. Accounts are created by the `manage-users` function after checking the caller |
| Service role key | Exposure in the browser | The key exists only inside the edge function environment |
| The page | Script injection | Strict Content Security Policy, text-only DOM construction |
| Live feed | Another company or driver reads live readouts, or forges them | `live_status` row level security, see below. No video or images are part of the row (live pictures are a separate table) |
| Driver PINs | Staff or an attacker reads PINs | Stored encrypted, key in Supabase Vault, readable only through the `manage-users` function with a per-driver permission check, every reveal recorded, see below |
| Minute history | Another company or driver reads it, or forges it | `trip_minutes` row level security, see below. Numbers only |
| Alerts | A driver silences monitoring | Page-hidden and camera-loss events are recorded and synchronised |

Out of scope: a driver who deliberately blocks the lens, covers the face or powers the device off cannot be fully prevented in software. The system records and reports such events where it can.

## Row level security

All tables have row level security enabled.

- `profiles`: a user reads their own row. Admins and managers also read rows in their company. Users may update only `full_name`, enforced by column grants.
- `companies`: members read their own company only.
- `trips` and `events`: drivers insert and update only rows with their own `driver_id` and their company. Admins and managers read all rows of their company. Drivers read their own.
- Drivers may update only the `false_alarm` column of their own events.
- Helper functions `my_company_id()` and `my_role()` are `security definer` with a fixed `search_path`, and are not callable by anonymous users.
- `platform_admins` lists the owner's email. `is_superadmin()` is true for a confirmed account with a listed email and is the basis of the owner's read access and company administration.
- Procedures `create_company` and `set_member_role` are `security definer`, check the caller and are granted to authenticated users only. Only the owner creates companies. Employers change roles inside their company and cannot assign the employer role or change their own role. `join_company` is no longer callable.
- Inactive profiles cannot insert trips or events.
- `driver_alert_settings` holds the alert settings of each driver. A driver reads only their own row and cannot change it. Employers and managers of the driver's company and the platform owner read, insert and update it, decided by `can_manage_driver()` (a `security definer` function with a fixed `search_path`, not callable anonymously). Inserts and updates must set `updated_by` to the caller. No row means the defaults apply.

- `live_status` holds one row per driver with the latest readouts while a trip or the live monitor runs. A driver inserts and updates only their own row, for their own company, and only a driver account may write. A driver reads their own row. Employers and managers read the rows of their company, and the platform owner reads all. There is no delete policy, and anonymous access is revoked. The `readings` column is limited to 8 KB (the app keeps it under 2 KB). The table is in the `supabase_realtime` publication, and Realtime applies the same read policy, so a dashboard user receives only the rows they may select.

- `trip_minutes` holds one summary row per minute of a trip: the mean fatigue score, trip fatigue, PERCLOS, blink rate, counts of yawns and drowsiness events, and the share of the minute with a visible face. Numbers only: no video, images, landmarks or location. A driver and the platform owner read their rows, and employers and managers read the rows of their company, decided by the same helper functions as for trips. A driver inserts rows only for their own trip, their own company and while active. Authenticated users have select and insert privileges only, so rows are written once and cannot be changed or deleted by a user; they go away with their trip. The driver app sends a minute only under the account of the driver who drove it.

The client uses only the public key. No service key is shipped.

## Account management function

Creating users needs the service role key, so it lives in the `manage-users` edge function and never in the browser. The trust boundary is the function:

- It validates the caller's token with the auth service, then reads the caller's profile and the owner list itself. Nothing the client sends about its own role is trusted.
- Permissions are checked per action: the owner may add employers and managers anywhere, employers add managers in their company, managers and employers add drivers in their company, and nobody changes their own status. There is no delete action. `remove_member` detaches an employer or manager from a company (the account remains); the last employer can only be removed by the owner, and drivers are deactivated instead. Emails listed in `platform_admins`, and the caller's own email, are refused by `create_staff`, and a trigger on `profiles` keeps owner accounts out of every company.
- Input is validated strictly (identifiers, email shape, PIN of 6 to 12 digits, field lengths), the body is limited to 8 KB, and CORS allows only the production site and `http://localhost:5173`.
- Errors are JSON with proper status codes. Logs hold the kind of failure only, never request bodies, PINs or passwords. Generated temporary passwords are returned once in the response and are not stored.
- Requests are limited to 30 per minute per caller, counted per function instance. It is a brake, not a global quota.
- Deactivation bans the sign in and sets `active` to false. An access token already issued stays valid until it expires, but the database refuses new trips and events from an inactive profile.

### Driver PINs

A driver signs in with a synthetic address built from the Driver ID and the company code, and the PIN is the password. A PIN of 6 to 12 digits is easy to guess compared with a password, so:

- The company code is not public. Brute force is limited by the authentication service's per-address and per-IP rate limits. Keep those at their defaults or stricter.
- PINs are never stored by the dashboard and are reset by an employer or manager. Prefer long PINs and avoid sequences.
- So that staff can look a PIN up again instead of resetting it, the `manage-users` function stores each PIN encrypted (`pgp_sym_encrypt`) in `driver_pins`, with a key held in Supabase Vault (migration 010). Signed-in users have no privileges on `driver_pins` or the key; only the function, using the service role, stores and reveals. The `reveal_driver_pin` action works only for a driver account, and only for the platform owner or an employer or manager of that driver's company. Every reveal writes a row to `driver_pin_reveals` (driver, who looked, when), which also has no user access. A reset replaces the stored PIN and signs the driver out everywhere. A PIN set before this feature exists only as a password hash and cannot be shown until it is reset. Anyone who can use the function's service role or read the Vault key can decrypt stored PINs, so treat those credentials accordingly.
- Deactivate a driver who leaves or loses a device. A driver account can see only its own data.
- Google and email-link sign in are for staff. Driver sign-in addresses never receive mail.

## Content Security Policy and headers

`vercel.json` sets:

- `default-src 'self'`; `script-src 'self' 'wasm-unsafe-eval'` (required by MediaPipe WebAssembly); `style-src 'self'` (no inline styles).
- `connect-src` limited to the application and the Supabase host, over HTTPS and over `wss:` for Realtime.
- `worker-src 'self' blob:`; `object-src 'none'`; `frame-ancestors 'none'`; `base-uri 'self'`.
- `Permissions-Policy: camera=(self), accelerometer=(self), gyroscope=(self)` with microphone, geolocation, payment and USB disabled. The motion sensors serve only the phone-in-stand check; their readings are not stored or sent, only the resulting `DEVICE_REMOVED` event.
- `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and HSTS.

Because inline styles are blocked, the code sets presentation through classes and attributes only.

## Data minimisation

Synchronised data: trip start and end, source (phone or webcam), device label, fatigue figures, alert counts, and per event the type, level, time, duration and a few small numeric metrics. Not synchronised: video, landmarks, location, audio. Images are sent only as the opt-in live picture below.

Events added for app state carry short values: `TAMPER_APP_HIDDEN` has `wakeLock` and `cause`, `OFFLINE` has a likely `reason` with the connection type, effective type, downlink, battery percent and charging state, `PHONE_CALL` has the signals that were seen, `APP_CLOSED` and `APP_UNFOCUSED` have none, and `MONITORING_PAUSED` has the likely `cause`, whether detection `resumed`, and the recovery `steps` the app took. These are guesses made on the device from browser signals; the app never reads calls, contacts, audio or location. A possible phone call is inferred from the camera and audio state, so it can be wrong in both directions.

The live view sends only readouts: numbers and short labels such as the fatigue score, whether the eyes are closed, the head angle against the baseline, open alert types, the last five events, the battery level and the frame rate. No image, video or landmark ever leaves the phone for it. A row exists only while a trip or the live monitor runs, and is marked ended afterwards. Connectivity logging adds offline durations and a reason to the trip and its events, and nothing about where the phone was.

The minute history adds, per minute of a trip, numbers derived from the readouts above (fatigue score, trip fatigue, PERCLOS, blink rate, yawn and drowsiness event counts, share of the minute with a face visible). It is read by the same people who read the trip: the driver, employers and managers of the company, and the platform owner. Trip fatigue is also kept on the driver's own device between trips (driver id, a number and a time) so a stopped and restarted trip continues from it; it is removed by Delete everything in Settings, and never carries over to another driver. The fatigue weights behind these numbers are unvalidated starting values, so the figures are an indication, not evidence, and should not be used alone for decisions about a person.

Location is not collected. The dashboard shows no distance or route.

## Live pictures

An employer can switch on live pictures for a single driver in the dashboard (`driver_alert_settings.live_pictures`, off by default). Only then does the driver app, during a trip, send one small still (about 160 by 120 pixels, JPEG, a few KB) every 5 seconds to `public.live_pictures`.

- One row per driver: every picture replaces the previous one, so only the latest exists. The app deletes it when the trip ends, when the setting is switched off and on sign-out; a database trigger deletes it when staff switch the setting off.
- Row level security: the driver inserts and updates only their own row, only while their `live_pictures` setting is true and only as a driver; the check constraint requires a JPEG data URL of at most 24,000 characters. A driver may delete their own row. The driver, the employers and managers of the same company, and the platform owner can read it. No other company or driver can.
- Nothing is stored on the phone and old pictures are never queued: a picture is skipped when the phone is offline, the app is hidden or the previous one is still on its way.
- The driver always knows: while pictures are sent the drive screen shows "Live picture shared with your employer every 5 s", and the consent text says so. The consent version was raised to 3, so every driver is asked again.
- A picture left behind when the app is killed stays until the next trip ends, the setting is switched off or the driver signs out; its `taken_at` time shows how old it is.

## Driver sign-in

The driver app requires a driver sign-in (company code, Driver ID and PIN) before any screen other than sign-in opens. Only active driver accounts with a company are accepted; staff, the platform owner and deactivated drivers are signed out with a message. The session is kept by the Supabase client, so the app works offline after the first sign-in, and the last known profile is cached locally for offline starts. Video is analysed on the device and never uploaded; the only picture that can leave it is the opt-in live picture above.

## Consent

The driver sees a consent screen before the camera starts. It explains what is measured, where data goes and the safety limits. The text covers live pictures, the app-state records and the possible-call guess. Consent is stored with a timestamp and version and is requested again when the version changes (version 3 added live pictures). Settings lets the driver export and delete local data, including the minute history. Employers using the system should also meet their own legal obligations on workplace monitoring, notice and retention.

## Reporting a vulnerability

Open a private security advisory on the repository, or contact the maintainer directly. Please do not file public issues for vulnerabilities.
