# manage-users

Edge Function that creates and manages accounts for the fleet dashboard. Browsers cannot do this safely because it needs the service role key, so the function authenticates the caller, applies the permission rules in `policy.ts`, and only then writes.

## Actions

All requests are `POST` with a JSON body and the signed-in user's `Authorization: Bearer <access token>` header (the Supabase client adds it).

| Action | Body | Who |
| --- | --- | --- |
| `create_staff` | `companyId`, `email`, `fullName`, `role` (`admin` or `manager`), optional `password` | Platform owner: admin or manager in any company. Employer (`admin`): managers in their own company. |
| `create_driver` | optional `companyId`, `driverCode`, `fullName`, `pin` (6 to 12 digits) | Platform owner, or employer or manager of the company. |
| `reset_driver_pin` | `userId`, `pin` | Same as `create_driver`, for a driver of that company. |
| `set_active` | `userId`, `active` | Employer over managers and drivers, manager over drivers, platform owner over anyone but themselves. Bans or unbans the sign-in. |
| `remove_member` | `userId` | Platform owner over any employer or manager but themselves; employer over managers of their company. The last employer only by the owner. Drivers are rejected (use `set_active`). Sets `company_id` to null; the auth account stays. |

`create_staff` returns 409 with code `platform_owner` for owner emails and `self` for the caller's own email. There is deliberately no delete action for accounts. Deactivate instead.

Responses are JSON. Success returns `userId` (and `temporaryPassword` once, when one was generated). Errors return `{ "error": "message", "code": "..." }` with status 400, 401, 403, 404, 409, 413, 429 or 500.

## Configuration

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided by the platform. Nothing else is needed. The service role key must never be placed in the web application or in a `VITE_` variable.

Allowed browser origins are listed in `ALLOWED_ORIGINS` in `index.ts` (the production site and `http://localhost:5173`).

## Deploy

Apply `supabase/migrations/004_platform_admin_and_driver_ids.sql` first, then:

    supabase functions deploy manage-users --project-ref jhjvxezfhglkahgzsivs

Keep JWT verification on (the default). The function verifies the token again and reads the caller's profile itself.

## Notes

- Driver sign-in addresses have the form `driverid.companycode@drivers.eyes-on-road.app`. They are never mailed.
- Requests are limited to 30 per minute per caller, counted per function instance.
- Failures are logged by kind only. Request bodies, PINs and passwords are never logged.
- `validate.ts` and `policy.ts` are plain TypeScript with tests in `validate.test.ts` (run with `npm test`).
