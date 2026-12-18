import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** False when the build has no Supabase configuration: the app then runs in local-only mode. */
export const syncConfigured: boolean = Boolean(url && anonKey);

/** The public project address and anon key, for the few requests that must bypass the client (keepalive writes). */
export function supabaseConfig(): { url: string; anonKey: string } | null {
  return syncConfigured && url && anonKey ? { url, anonKey } : null;
}

let client: SupabaseClient | null = null;

/**
 * The dashboard signs in through redirects (Google, email links, password recovery),
 * so it reads the session from the address and uses the code flow. The driver app never does.
 */
const onDashboard = typeof location !== 'undefined' && location.pathname.startsWith('/dashboard');

/**
 * The driver app and the dashboard share one origin, so each keeps its session under its own
 * storage key: signing in or out of one never changes the other.
 */
export const AUTH_STORAGE_KEY = onDashboard ? 'eyes-on-road-dashboard-auth' : 'eyes-on-road-driver-auth';

/** Sessions used to live under the library's default key, shared by both apps. Each app takes its own copy once. */
function adoptSharedSession(): void {
  try {
    if (!url || localStorage.getItem(AUTH_STORAGE_KEY) !== null) return;
    const ref = new URL(url).hostname.split('.')[0];
    const legacy = localStorage.getItem(`sb-${ref}-auth-token`);
    if (legacy !== null) localStorage.setItem(AUTH_STORAGE_KEY, legacy);
  } catch {
    // Storage may be unavailable; the user simply signs in again.
  }
}

/** Lazily created client using the public anon key; access control is enforced by row level security. */
export function getSupabase(): SupabaseClient | null {
  if (!syncConfigured || !url || !anonKey) return null;
  if (!client) adoptSharedSession();
  client ??= createClient(url, anonKey, {
    auth: {
      storageKey: AUTH_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: onDashboard,
      ...(onDashboard ? { flowType: 'pkce' as const } : {}),
    },
  });
  return client;
}
