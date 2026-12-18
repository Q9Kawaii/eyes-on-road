# Fleet dashboard

The dashboard lives at `/dashboard`. It reads data through the signed-in user's session, so every figure respects row level security.

## Roles

| Role | Access |
| --- | --- |
| Platform owner | Any confirmed account whose email is listed in `public.platform_admins`. Creates and deactivates companies, adds employers, sees every company through the company switcher in the header. |
| Employer (`admin`) | One company. Sees its drivers, trips and events. Adds managers and drivers, changes roles, deactivates managers and drivers. |
| Manager | One company, same data as the employer. Adds drivers and deactivates them. Cannot add managers or change roles. |
| Driver | Own trips and events only. Drivers use the driver app. The dashboard shows only their own figures. |

A signed-in person with no company, who is not the platform owner, sees "This account has no access yet. Ask your administrator." A deactivated account sees a message saying so.

## Sign in

The dashboard offers email and password, Continue with Google, and "Email me a sign-in link". A forgotten password is reset with the "Forgot password?" link, which emails a link and then asks for a new password. There is no public sign up.

- Google and email links return to `/dashboard/`. Setup of Google is in [GOOGLE_SIGN_IN.md](GOOGLE_SIGN_IN.md).
- The sign-in link and the reset link use the code flow, so open the email in the same browser that asked for it.
- An email link can create an account for a new address. That account has no access until an administrator adds it to a company, or the address is a platform owner.

## Setting up a company

1. The platform owner signs in and opens Companies.
2. Create company. The company code is shown once in a panel and stays visible in the table.
3. Add employer: pick the company, enter the email and full name. Leave the temporary password empty to have one generated. It is shown once with a copy button, so share it securely. The employer can also use Google or an email link with the same address.
4. The employer signs in, and can then add managers on the Team page and drivers on the Driver accounts page.
5. Deactivating a company blocks adding drivers. Use Open in the table or the header switcher to work inside any company.

## Driver accounts

On Driver accounts, employers and managers add a driver with a Driver ID (2 to 32 letters, digits or hyphens, unique in the company), a full name and a PIN of 6 to 12 digits. Generate creates a random PIN. After creation the company code, Driver ID and PIN are shown once with copy buttons. Give them to the driver in person.

- Reset PIN generates a new PIN and shows it once. The old PIN stops working.
- On a driver's page, Sign-in details shows the company code, the Driver ID and a Show PIN button. PINs are kept encrypted with a key in Supabase Vault (migration 010) and can be read only through the `manage-users` function, by employers and managers allowed to manage that driver and by the platform owner. Every time a PIN is shown, it is recorded with the name of the person who looked and the time. A PIN set before PINs were kept cannot be shown; reset it once and it will be available.
- Deactivate stops the driver from signing in. Reactivate restores access. Data stays.
- The table shows Driver ID, name, status and the last trip within 90 days.

The driver opens the app, which shows the sign-in screen, and enters the company code, Driver ID and PIN. The app does not work without signing in, and staff or deactivated accounts are turned away. The company code is also shown on the Driver accounts and Team pages.

## Alert settings per driver

On a driver's detail page, employers, managers and the platform owner see an Alert settings card: sensitivity (Low: fewer alerts and later warnings, Medium: balanced, High: earlier warnings and more alerts), spoken warnings, volume and vibration. Save stores them for that driver and shows "Last changed <time> ago by <name>". The Driver accounts table links to the same page. A driver without saved settings uses the defaults: Medium, spoken warnings on, volume 80%, vibration on. Drivers cannot change these values; the app applies changes at the next sign in, app start or trip, and keeps the last values when offline.

## Team

The Team page lists employers and managers. Employers add managers by email, optionally with a temporary password that is shown once. Employers change roles between manager and driver. Only the platform owner assigns the employer role. Nobody changes their own role or status. Deactivating a manager blocks their sign in.

### Removing staff

Remove detaches an employer or manager from the company. A confirmation names the person and the company. They lose access, but their sign-in account remains and can be added again later. The platform owner may remove any employer or manager; an employer may remove managers of their own company. Nobody removes themselves, and the last employer of a company can only be removed by the platform owner. Drivers are never removed, because their trip history must stay; use Deactivate instead.

### The owner account

The platform owner account never belongs to a company. Adding the owner's email, or your own email, as a team member or employer is refused, and the database enforces the same rule.

## Pages

- Companies (platform owner): list, create, activate and deactivate, add employer.
- Live (employers, managers and the platform owner): drivers on the road right now. See below.
- Overview: key figures for 7, 30 or 90 days, a fleet trend and the alert type breakdown.
- Drivers: sortable, searchable table with CSV export.
- Driver detail: alert settings, figures, trend, trips and recent events for one driver.
- Trip detail: fatigue over the trip (see below) and an event timeline on a time axis. Dashed outlines mark alerts that the driver reported as false alarms.
- Driver accounts: Driver IDs, PINs and status.
- Team: company code, staff, roles and status.

## Live tab

Live lists the drivers whose driver app updated its status in the last 15 seconds and is not ended, each with a Live badge, the state (driving, calibrating, paused), the age of the last update, the fatigue score, trip fatigue with its trend and a short sentence, and the open alerts. Recently ended lists sessions that stopped within the last 12 hours, including sessions that lost contact. The platform owner sees the company chosen in the header.

Open a driver to see a live detail view with the same cards as the driver app's live monitor (fatigue, eyes, PERCLOS, head pose, looking away, phone use, looking at phone, face, stand, camera quality, phone status), the open alerts and the last five events, updating as the phone reports. When updates stop for more than 15 seconds the page shows an Offline or stale banner, greys the readings and stays on the last values. A small green Live marker also appears next to drivers who are live on the Drivers list and on the driver page.

Data arrives through a Realtime subscription to `live_status`, with a poll every 5 seconds as a fallback; the page says which is in use. It shows readouts only. There is no video and no location. Live pictures, where an employer has switched them on for a driver, are separate and show only the latest small still. A phone without a connection cannot be shown live, see Offline driving.

## Fatigue over a trip

Trip detail shows one point for each minute of the trip. The solid line is the current fatigue score; the dashed line is trip fatigue, which builds over the whole trip and fades with a 30 minute half-life, so it stays high after the current score calms down. Yawns (diamonds) and confirmed drowsiness alerts (triangles) are marked below the lines, and missing minutes, or minutes with too little of the face visible to judge, leave gaps. The two lines differ in dash pattern as well as colour, and a table with the same numbers is available to screen readers.

Under the chart, a table compares the first 10 minutes (Start), the 10 minutes ending 30 minutes before the latest (30 min ago) and the latest 10 (Now, or End of trip for a finished trip) by mean fatigue score, PERCLOS, blink rate and yawns, with a plain sentence such as "Calm now, but showed signs of fatigue 20 min ago". A window that would overlap the latest one, or has fewer than five usable minutes, reads Not enough data. Trips recorded before the minute history existed show "Minute history was not recorded for this trip".

The fatigue weights, thresholds and wording rules behind trip fatigue and the sentence are starting values. They have not been validated against real drives, so treat trip fatigue as an indication for a conversation about rest, not as a measurement, and expect the numbers to change when they are tuned.

## Offline driving

The driver app records stretches of at least 10 seconds without a connection during a trip and sends them with the trip when it is back online. The driver page shows, for the selected range, the share of finished trip time spent offline, the number of trips that started offline and the number of offline stretches. The Drivers table has an Offline % column. A driver gets an Often offline badge when, in the last 30 days (whatever range is selected), more than 30 percent of trip time was offline or at least 3 trips started offline. The limits are `OFFLINE_SHARE_LIMIT`, `OFFLINE_START_LIMIT` and `OFFLINE_WINDOW_DAYS` in `dashboard/src/analytics/offline.ts`. Trip timelines show each stretch as "No connection". These events are informational (level 0), so they never count as alerts.

## Metric definitions

- Alert: an event with level 1 or higher that was not reported as a false alarm. Level 0 events are informational, and OFFLINE events ("No connection") are never counted as alerts.
- Driving hours: the sum of the duration of finished trips. A trip counts for at most 24 hours. Trips still open count for zero.
- Active drivers: distinct drivers with at least one trip in the range.
- Alerts per hour: alerts divided by driving hours.
- Microsleeps and phone use events: alerts of type MICROSLEEP and PHONE_USE.
- Looking at phone: alerts of type LOOKING_AT_PHONE, where the driver's eyes were on the mounted screen or a phone in the lap or hand. They count in the alert totals and the type breakdown.
- Phone removed from stand: alerts of type DEVICE_REMOVED, recorded when the driver app sensed that the phone left its windscreen stand during a trip. It appears in the overview and driver figures, in trip timelines and in the events tables, labelled "Phone removed from stand".
- False alarm rate: false-alarm reports divided by all warning events (level 1 or higher). Shown as not available when there were none.
- Average fatigue: trip averages weighted by trip duration. Maximum fatigue: the highest trip maximum.
- Daily trend: alerts per driving hour for each calendar day in the viewer's time zone, using the trip start day for hours. Days without driving show a gap.

### Risk score

The risk score runs from 0 to 100 and is the sum of five capped components:

| Component | Maximum points | Reaches the maximum at |
| --- | --- | --- |
| Alerts per hour | 40 | 12 per hour |
| Microsleeps per hour | 25 | 0.5 per hour |
| Phone use events per hour | 15 | 2 per hour |
| Average fatigue | 10 | score 60 |
| Maximum fatigue | 10 | score 100 |

Rates use at least one hour of driving as the denominator. A driver with no driving time scores 0. Levels: low below 25, medium from 25 to 49, high from 50. The score is a triage aid for conversations about rest and training, not a disciplinary measure.

## Limits

Queries are paginated at 1000 rows and capped at 5000 trips and 20000 events per range. When a cap applies, the dashboard says so. Trip and event lists in detail views are limited as well. The minute history of one trip is read in pages of 1000 rows up to 2881 rows (48 hours).
