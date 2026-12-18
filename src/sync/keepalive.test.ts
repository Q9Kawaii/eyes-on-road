import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildKeepaliveDelete, buildKeepaliveUpsert, createKeepaliveWriter } from './keepalive';

function fakeClient(token: string | null) {
  let listener: ((event: string, session: { access_token: string } | null) => void) | null = null;
  const client = {
    auth: {
      onAuthStateChange: (l: typeof listener) => {
        listener = l;
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
      getSession: () => Promise.resolve({ data: { session: token ? { access_token: token } : null } }),
    },
  } as unknown as SupabaseClient;
  return { client, emit: (t: string | null) => listener?.('TOKEN_REFRESHED', t ? { access_token: t } : null) };
}

describe('buildKeepaliveUpsert', () => {
  it('builds a keepalive upsert with the auth headers', () => {
    const r = buildKeepaliveUpsert('https://x.supabase.co/', 'anon', 'tok', 'live_status', 'driver_id', { driver_id: 'd' });
    expect(r.url).toBe('https://x.supabase.co/rest/v1/live_status?on_conflict=driver_id');
    expect(r.init.keepalive).toBe(true);
    expect(r.init.method).toBe('POST');
    expect(r.init.headers).toMatchObject({ apikey: 'anon', Authorization: 'Bearer tok', Prefer: 'resolution=merge-duplicates,return=minimal' });
    expect(r.init.body).toBe('{"driver_id":"d"}');
  });
});

describe('buildKeepaliveDelete', () => {
  it('builds a keepalive delete filtered by one column', () => {
    const r = buildKeepaliveDelete('https://x.supabase.co', 'anon', 'tok', 'live_pictures', 'driver_id', 'a b');
    expect(r.url).toBe('https://x.supabase.co/rest/v1/live_pictures?driver_id=eq.a%20b');
    expect(r.init).toMatchObject({ method: 'DELETE', keepalive: true });
    expect(r.init.headers).toMatchObject({ Authorization: 'Bearer tok' });
  });
});

describe('createKeepaliveWriter', () => {
  it('returns null without configuration', () => {
    expect(createKeepaliveWriter(fakeClient('t').client, null)).toBeNull();
  });

  it('refuses to send before a token is known, then sends with the latest token', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 201 }));
    const f = fakeClient(null);
    const writer = createKeepaliveWriter(f.client, { baseUrl: 'https://x.supabase.co', anonKey: 'anon', fetcher });
    expect(writer?.upsert('live_status', 'driver_id', {})).toBe(false);
    f.emit('first');
    f.emit('second');
    expect(writer?.upsert('live_status', 'driver_id', { a: 1 })).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const init = (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.headers).toMatchObject({ Authorization: 'Bearer second' });
  });

  it('takes the stored session token at start', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 201 }));
    const writer = createKeepaliveWriter(fakeClient('stored').client, { baseUrl: 'https://x.supabase.co', anonKey: 'anon', fetcher });
    await Promise.resolve();
    await Promise.resolve();
    expect(writer?.upsert('t', 'k', {})).toBe(true);
  });

  it('removes rows only once a token is known', () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 204 }));
    const f = fakeClient(null);
    const writer = createKeepaliveWriter(f.client, { baseUrl: 'https://x.supabase.co', anonKey: 'anon', fetcher });
    expect(writer?.remove('live_pictures', 'driver_id', 'd')).toBe(false);
    f.emit('t');
    expect(writer?.remove('live_pictures', 'driver_id', 'd')).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not throw when the request rejects', async () => {
    const fetcher = vi.fn(() => Promise.reject(new Error('offline')));
    const f = fakeClient('t');
    const writer = createKeepaliveWriter(f.client, { baseUrl: 'https://x.supabase.co', anonKey: 'anon', fetcher });
    f.emit('t');
    expect(writer?.upsert('t', 'k', {})).toBe(true);
    await Promise.resolve();
  });
});
