/**
 * SupabaseStore parts that need no database: change notifications (Realtime,
 * with checking every so often when Realtime does not work), file names in
 * the Storage bucket, and what people see when Supabase cannot be reached.
 * The store against a real database: tests/supabase/store-conformance.test.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PermissionError, StorageError } from '../../src/core/errors';
import { OFFLINE_MESSAGE, PAUSED_MESSAGE } from '../../src/storage/supabase/errors';
import { SupabaseStore, blobKeyFromObjectName, blobObjectName } from '../../src/storage/supabase/store';

function fakeRealtimeClient(status: 'SUBSCRIBED' | 'CHANNEL_ERROR') {
  const handlers: (() => void)[] = [];
  const removed: unknown[] = [];
  let pollCalls = 0;
  let latest = '2026-01-01T00:00:00+00:00';
  let count = 3;
  const channel = {
    on: (_type: string, filter: unknown, cb: () => void) => { handlers.push(cb); (channel as { filter?: unknown }).filter = filter; return channel; },
    subscribe: (cb: (s: string) => void) => { cb(status); return channel; },
  };
  const client = {
    channel: () => channel,
    removeChannel: async (ch: unknown) => { removed.push(ch); return 'ok'; },
    from: () => {
      const q = {
        select: () => q, order: () => q, limit: () => q,
        then: (resolve: (v: unknown) => unknown) => {
          pollCalls++;
          return Promise.resolve({ data: [{ updated_at: latest }], count, error: null, status: 200 }).then(resolve);
        },
      };
      return q;
    },
  };
  return {
    client: client as never, channel, handlers, removed,
    change: () => { latest = '2026-01-02T00:00:00+00:00'; count++; },
    pollCalls: () => pollCalls,
  };
}

describe('SupabaseStore change notifications', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('listens to the table through Realtime and stops when the last listener leaves', async () => {
    const f = fakeRealtimeClient('SUBSCRIBED');
    const store = new SupabaseStore(f.client, { pollIntervalMs: 0 });
    let calls = 0;
    const off = store.subscribe('offerings', () => { calls++; });
    expect((f.channel as { filter?: unknown }).filter).toEqual({ event: '*', schema: 'public', table: 'offerings' });
    f.handlers[0]();
    expect(calls).toBe(1);
    store.changed('offerings');
    expect(calls).toBe(2);
    off();
    expect(f.removed.length).toBe(1);
    store.changed('offerings');
    expect(calls).toBe(2);
  });

  it('looks for changes every so often when Realtime is not working', async () => {
    vi.useFakeTimers();
    const f = fakeRealtimeClient('CHANNEL_ERROR');
    const store = new SupabaseStore(f.client, { pollIntervalMs: 1000 });
    let calls = 0;
    store.subscribe('terms', () => { calls++; });
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(0);
    f.change();
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(1);
    await store.close();
    const before = f.pollCalls();
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.pollCalls()).toBe(before);
  });

  it('people (read through a view) are also checked when Realtime works', async () => {
    vi.useFakeTimers();
    const f = fakeRealtimeClient('SUBSCRIBED');
    const store = new SupabaseStore(f.client, { pollIntervalMs: 1000 });
    store.subscribe('people', () => {});
    store.subscribe('terms', () => {});
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.pollCalls()).toBe(2);  // two requests for people, none for terms
    await store.close();
  });
});

describe('SupabaseStore files', () => {
  it('stores simple keys as they are and others in a reversible safe form', () => {
    expect(blobObjectName('5d6f9a1e-3b7c-4d2e-9f10-112233445566')).toBe('5d6f9a1e-3b7c-4d2e-9f10-112233445566');
    for (const key of ['covers/2026 spring.png', 'ünïcode & spaces?.pdf', 'a.b', '']) {
      const name = blobObjectName(key);
      expect(name).toMatch(/^[A-Za-z0-9_-]*\.b64$/);
      expect(blobKeyFromObjectName(name)).toBe(key);
    }
  });

  it('puts, gets, lists and removes through the "attachments" bucket', async () => {
    const objects = new Map<string, Blob>();
    const buckets: string[] = [];
    const client = {
      storage: {
        from: (bucket: string) => {
          buckets.push(bucket);
          return {
            upload: async (name: string, blob: Blob) => { objects.set(name, blob); return { data: {}, error: null }; },
            download: async (name: string) => objects.has(name)
              ? { data: objects.get(name), error: null }
              : { data: null, error: { message: 'Object not found', statusCode: '404' } },
            remove: async (names: string[]) => { for (const n of names) objects.delete(n); return { data: [], error: null }; },
            list: async () => ({ data: [...objects.keys()].map(name => ({ name, id: `id-${name}` })), error: null }),
          };
        },
      },
    };
    const store = new SupabaseStore(client as never, { realtime: false, pollIntervalMs: 0 });
    await store.blobs.put('logo', new Blob(['png'], { type: 'image/png' }));
    await store.blobs.put('covers/front page.png', new Blob(['x']));
    expect(await (await store.blobs.get('logo'))!.text()).toBe('png');
    expect(await store.blobs.get('missing')).toBeNull();
    expect((await store.blobs.keys()).sort()).toEqual(['covers/front page.png', 'logo']);
    await store.blobs.remove('logo');
    expect(await store.blobs.keys()).toEqual(['covers/front page.png']);
    expect(new Set(buckets)).toEqual(new Set(['attachments']));
  });

  it('a refused upload is a PermissionError', async () => {
    const client = { storage: { from: () => ({ upload: async () => ({ data: null, error: { message: 'new row violates row-level security policy', statusCode: '403' } }) }) } };
    const store = new SupabaseStore(client as never, { realtime: false, pollIntervalMs: 0 });
    await expect(store.blobs.put('x', new Blob(['x']))).rejects.toBeInstanceOf(PermissionError);
  });
});

describe('SupabaseStore when Supabase cannot be reached', () => {
  function failing(status: number, error: Record<string, unknown>) {
    const q = {
      select: () => q, eq: () => q, or: () => q, order: () => q, range: () => q, insert: () => q, single: () => q, maybeSingle: () => q,
      then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error, status }).then(resolve),
    };
    return { from: () => q, rpc: async () => ({ data: null, error, status }) } as never;
  }

  it('offline: StorageError("unavailable") with a plain message', async () => {
    const store = new SupabaseStore(failing(0, { message: 'TypeError: Failed to fetch' }), { realtime: false, pollIntervalMs: 0 });
    const err = await store.collection('people').list().catch(e => e);
    expect(err).toBeInstanceOf(StorageError);
    expect(err.code).toBe('unavailable');
    expect(err.message).toBe(OFFLINE_MESSAGE);
    expect(await store.health()).toEqual({ ok: false, detail: OFFLINE_MESSAGE });
  });

  it('paused project: says so and how to restore it', async () => {
    const store = new SupabaseStore(failing(540, { message: 'Project paused' }), { realtime: false, pollIntervalMs: 0 });
    await expect(store.collection('terms').get('5d6f9a1e-3b7c-4d2e-9f10-112233445566')).rejects.toThrow(PAUSED_MESSAGE);
  });

  it('describes itself honestly', () => {
    const store = new SupabaseStore(failing(0, {}), { realtime: false });
    expect(store.kind).toBe('supabase');
    expect(store.capabilities).toEqual({
      multiUser: true, enforcesPermissions: true, realtime: true, publicRegistration: true,
      scheduledJobs: true, attachments: true, transactions: false, offline: false,
    });
    expect((store as { transaction?: unknown }).transaction).toBeUndefined();
  });
});
