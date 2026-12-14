# Enabling Google sign in

The dashboard offers "Continue with Google". It works only after Google and Supabase are configured as below. Google sign in is for staff. Drivers use their Driver ID and PIN.

A Google account that is not the platform owner and has not been added to a company signs in to the message "This account has no access yet". An administrator then adds the same email address as an employer or manager.

## 1. Google Cloud Console

1. Open https://console.cloud.google.com and select or create a project.
2. Go to APIs and Services, then OAuth consent screen. Choose External, enter the application name, support email and developer contact email, and save. Publish the app (move it from Testing to In production) so that people outside your test list can sign in. The default scopes (email, profile, openid) need no review.
3. Go to APIs and Services, then Credentials. Choose Create credentials, then OAuth client ID.
4. Application type: Web application.
5. Authorised JavaScript origins: `https://eyes-on-road.vercel.app`
6. Authorised redirect URIs: `https://jhjvxezfhglkahgzsivs.supabase.co/auth/v1/callback`
7. Create, then copy the client ID and the client secret.

## 2. Supabase Dashboard

1. Authentication, then Sign In / Providers, then Google.
2. Enable the provider, paste the client ID and the client secret, and save.
3. Authentication, then URL Configuration:
   - Site URL: `https://eyes-on-road.vercel.app`
   - Redirect URLs (add both):
     - `https://eyes-on-road.vercel.app/dashboard/**`
     - `http://localhost:5173/**`

The same redirect URLs are used by the email sign-in link and the password reset link. Check that Authentication, then Email, allows sign in by email and that the email templates are enabled.

## 3. Check

1. Open https://eyes-on-road.vercel.app/dashboard/.
2. Choose Continue with Google and pick the owner's Google account. You return to the dashboard and see the Companies page.
3. A different Google account shows "This account has no access yet. Ask your administrator."

## Troubleshooting

- `redirect_uri_mismatch` from Google: the redirect URI in step 1.6 must match exactly, including `https` and the path `/auth/v1/callback`.
- Returned to the site root or a different page: the Site URL or redirect URLs in step 2.3 are missing or do not match.
- "Unsupported provider": the Google provider is not enabled in Supabase.
- Access blocked, app not verified: the consent screen is still in Testing and the account is not a listed test user.
