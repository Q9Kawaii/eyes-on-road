# Fleet dashboard

The dashboard lives at `/dashboard`. It reads data through the signed-in user's session, so every figure respects row level security.

## Roles

| Role | Access |
| --- | --- |
| admin | Whole company, team page, role changes. Created by the person who creates the company. |
| manager | Whole company, read only. |
| driver | Own trips and events only. The dashboard shows a note that fleet views need a manager role. |

New members join as drivers. An admin promotes a driver to manager or demotes a manager to driver on the Team page. An admin cannot change their own role.

## Invite flow

1. A person signs up with email, password and full name.
2. With no company, the dashboard offers Create company or Join with invite code.
3. Creating a company makes the person its admin and generates an eight character invite code.
4. The admin shares the code from the Team page. Drivers enter it in the driver app account screen or on the dashboard.
5. Joining sets the driver's company. Trips recorded afterwards are synchronised to that company.

## Pages

- Overview: key figures for 7, 30 or 90 days, a fleet trend and the alert type breakdown.
- Drivers: sortable, searchable table with CSV export.
- Driver detail: figures, trend, trips and recent events for one driver.
- Trip detail: event timeline on a time axis. Dashed outlines mark alerts that the driver reported as false alarms.
- Team: invite code and members.

## Metric definitions

- Alert: an event with level 1 or higher that was not reported as a false alarm. Level 0 events are informational.
- Driving hours: the sum of the duration of finished trips. A trip counts for at most 24 hours. Trips still open count for zero.
- Active drivers: distinct drivers with at least one trip in the range.
- Alerts per hour: alerts divided by driving hours.
- Microsleeps and phone use events: alerts of type MICROSLEEP and PHONE_USE.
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

Queries are paginated at 1000 rows and capped at 5000 trips and 20000 events per range. When a cap applies, the dashboard says so. Trip and event lists in detail views are limited as well.
