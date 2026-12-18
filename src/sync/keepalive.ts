import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseConfig } from './supabase';

export interface KeepaliveRequest {
  url: string;
  init: RequestInit;
}

/**
 * An upsert as a plain request. A page that is hiding or closing cannot rely on timers or on the client library's
 * promises, but `fetch` with `keepalive` is allowed to finish after the page is gone. The access token is passed in
 * and goes only into the Authorization header.
 */
export function buildKeepaliveUpsert(baseUrl: string, anonKey: string, token: string, table: string, onConflict: string, row: object): KeepaliveRequest {
  return {
    url: `${baseUrl.replace(/\/+$/, '')}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`,
    init: {
      method: 'POST',
      keepalive: true,
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(row),
    },
  };
}

/** A delete of the rows where `column` equals `value`, as a plain request. */
export function buildKeepaliveDelete(baseUrl: string, anonKey: string, token: string, table: string, column: string, value: string): KeepaliveRequest {
  return {
    url: `${baseUrl.replace(/\/+$/, '')}/rest/v1/${table}?${encodeURIComponent(column)}=eq.${encodeURIComponent(value)}`,
    init: {
      method: 'DELETE',
      keepalive: true,
      headers: { apikey: anonKey, Authorization: `Bearer ${token}`, Prefer: 'return=minimal' },
    },
  };
}

/** Sends one write that survives the page. Each returns false when it could not even be started. */
export interface KeepaliveWriter {
  upsert(table: string, onConflict: string, row: object): boolean;
  remove(table: string, column: string, value: string): boolean;
}

export interface KeepaliveDeps {
  baseUrl: string;
  anonKey: string;
  fetcher?: typeof fetch;
}

/**
 * Follows the signed in user's access token so a write can start synchronously, which is all a hiding page gets.
 * The token stays in this closure and is never logged.
 */
export function createKeepaliveWriter(client: SupabaseClient, deps: KeepaliveDeps | null = defaultDeps()): KeepaliveWriter | null {
  if (!deps) return null;
  let token: string | null = null;
  client.auth.onAuthStateChange((_event, session) => {
    token = session?.access_token ?? null;
  });
  void client.auth.getSession().then(({ data }) => {
    token ??= data.session?.access_token ?? null;
  }, () => undefined);
  const send = deps.fetcher ?? ((input, init) => fetch(input, init));
  const start = (request: KeepaliveRequest): boolean => {
    try {
      void send(request.url, request.init).catch(() => undefined);
      return true;
    } catch {
      return false;
    }
  };
  return {
    upsert: (table, onConflict, row) => (token ? start(buildKeepaliveUpsert(deps.baseUrl, deps.anonKey, token, table, onConflict, row)) : false),
    remove: (table, column, value) => (token ? start(buildKeepaliveDelete(deps.baseUrl, deps.anonKey, token, table, column, value)) : false),
  };
}

function defaultDeps(): KeepaliveDeps | null {
  const config = supabaseConfig();
  return config ? { baseUrl: config.url, anonKey: config.anonKey } : null;
}
