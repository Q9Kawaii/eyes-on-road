import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** False when the build has no Supabase configuration: the app then runs in local-only mode. */
export const syncConfigured: boolean = Boolean(url && anonKey);

let client: SupabaseClient | null = null;

/**
 * The dashboard signs in through redirects (Google, email links, password recovery),
 * so it reads the session from the address and uses the code flow. The driver app never does.
 */
const onDashboard = typeof location !== 'undefined' && location.pathname.startsWith('/dashboard');

/** Lazily created client using the public anon key; access control is enforced by row level security. */
export function getSupabase(): SupabaseClient | null {
  if (!syncConfigured || !url || !anonKey) return null;
  client ??= createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: onDashboard,
      ...(onDashboard ? { flowType: 'pkce' as const } : {}),
    },
  });
  return client;
}
