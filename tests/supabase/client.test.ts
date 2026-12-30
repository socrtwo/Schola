/**
 * Supabase settings checks (never a secret key), error messages, links from
 * Supabase emails, and the connector's connection test with a fake server.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ConflictError, DomainError, NotFoundError, PermissionError, StorageError, ValidationError,
} from '../../src/core/errors';
import {
  SECRET_KEY_MESSAGE, captureAuthLink, checkSettings, normalizeUrl, takePendingLink, webBaseUrl,
} from '../../src/storage/supabase/client';
import { OUTDATED_MESSAGE, SCHEMA_VERSION } from '../../src/storage/supabase/schemaVersion';
import {
  NOT_INSTALLED_MESSAGE, OFFLINE_MESSAGE, PAUSED_MESSAGE, toScholaError,
} from '../../src/storage/supabase/errors';
import { connector, testSupabaseConnection } from '../../src/storage/supabase';

/** A fake unsigned JWT with this payload (the shape of Supabase's legacy keys). */
function fakeKey(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature-not-checked-here`;
}
const ANON = fakeKey({ iss: 'supabase', ref: 'exampleproject', role: 'anon' });
const SERVICE = fakeKey({ iss: 'supabase', ref: 'exampleproject', role: 'service_role' });
const URL_OK = 'https://exampleproject.supabase.co';

describe('Supabase settings', () => {
  it('accepts the anon key and publishable keys', () => {
    expect(checkSettings({ url: URL_OK, anonKey: ANON })).toEqual({ ok: true, url: URL_OK, anonKey: ANON });
    expect(checkSettings({ url: `${URL_OK}/rest/v1/`, anonKey: ' sb_publishable_example123 ' }))
      .toEqual({ ok: true, url: URL_OK, anonKey: 'sb_publishable_example123' });
    expect(checkSettings({ url: 'http://localhost:54321', anonKey: ANON }).ok).toBe(true);
  });

  it('refuses the service_role key and secret keys, with an explanation', () => {
    expect(checkSettings({ url: URL_OK, anonKey: SERVICE })).toEqual({ ok: false, message: SECRET_KEY_MESSAGE });
    expect(checkSettings({ url: URL_OK, anonKey: 'sb_secret_example' })).toEqual({ ok: false, message: SECRET_KEY_MESSAGE });
  });

  it('explains missing or malformed settings', () => {
    expect(checkSettings({ url: '', anonKey: ANON })).toMatchObject({ ok: false, message: expect.stringContaining('Project URL') });
    expect(checkSettings({ url: 'exampleproject.supabase.co', anonKey: ANON }).ok).toBe(false);
    expect(checkSettings({ url: 'http://exampleproject.supabase.co', anonKey: ANON })).toMatchObject({ ok: false, message: expect.stringContaining('https://') });
    expect(checkSettings({ url: URL_OK, anonKey: '' })).toMatchObject({ ok: false, message: expect.stringContaining('publishable') });
    expect(checkSettings({ url: URL_OK, anonKey: 'hello' })).toMatchObject({ ok: false, message: expect.stringContaining('does not look like') });
    expect(checkSettings({ url: URL_OK, anonKey: fakeKey({ role: 'authenticated' }) }).ok).toBe(false);
    expect(normalizeUrl(' https://x.supabase.co/// ')).toBe('https://x.supabase.co');
  });

  it('emails send people back to this page on the web, and to the Site URL from the desktop app', () => {
    expect(webBaseUrl({ protocol: 'https:', origin: 'https://school.example.org', pathname: '/Schola/' })).toBe('https://school.example.org/Schola/');
    expect(webBaseUrl({ protocol: 'file:', origin: 'null', pathname: '/app/index.html' })).toBeUndefined();
    expect(webBaseUrl({ protocol: 'capacitor:', origin: 'capacitor://localhost', pathname: '/' })).toBeUndefined();
  });
});

describe('Supabase errors in plain language', () => {
  const w = { action: 'write' as const, collection: 'people', id: 'x' };
  it.each([
    [{ message: 'TypeError: Failed to fetch' }, 0, StorageError, OFFLINE_MESSAGE],
    [{ message: 'Project paused' }, 540, StorageError, PAUSED_MESSAGE],
    [{ message: 'upstream' }, 503, StorageError, PAUSED_MESSAGE],
    [{ code: '42501', message: 'new row violates row-level security policy for table "people"' }, 403, PermissionError, 'Your account is not allowed to do that. Nothing was saved.'],
    [{ code: '42703', message: 'column settings.site_pages does not exist' }, 400, StorageError, OUTDATED_MESSAGE],
    [{ code: 'PGRST204', message: "Could not find the 'fund' column of 'payments' in the schema cache" }, 400, StorageError, OUTDATED_MESSAGE],
    [{ code: '42501', message: 'Only an administrator can change accounts and roles. Nothing was saved.' }, 403, PermissionError, 'Only an administrator can change accounts and roles. Nothing was saved.'],
    [{ code: 'PGRST301', message: 'JWT expired' }, 401, PermissionError, 'Your sign-in has expired. Please sign in again. Nothing was saved.'],
    [{ code: '23505', message: 'duplicate key' }, 409, ConflictError, undefined],
    [{ code: 'PGRST205', message: 'Could not find the table' }, 404, StorageError, NOT_INSTALLED_MESSAGE],
    [{ code: '22P02', message: 'invalid input syntax for type uuid' }, 400, ValidationError, undefined],
    [{ code: 'SCH01', message: 'Schola needs at least one active administrator.' }, 400, DomainError, 'Schola needs at least one active administrator.'],
    [{ code: 'SCH03', message: 'This offering is full. Nothing was saved.' }, 400, DomainError, 'This offering is full. Nothing was saved.'],
    [{ code: 'PGRST116', message: '0 rows' }, 406, NotFoundError, undefined],
  ])('%o (HTTP %i)', (e, status, cls, message) => {
    const err = toScholaError(e, status, w);
    expect(err).toBeInstanceOf(cls);
    if (message) expect(err.message).toBe(message);
    if (err instanceof StorageError) expect(err.key).toBe('supabase');
  });
});

describe('Links from Supabase emails', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubPage(href: string) {
    const url = new URL(href);
    const replaced: string[] = [];
    vi.stubGlobal('location', { href, hash: url.hash, search: url.search, protocol: url.protocol, origin: url.origin, pathname: url.pathname });
    vi.stubGlobal('history', { state: null, replaceState: (_s: unknown, _t: string, u: string) => { replaced.push(u); } });
    return replaced;
  }

  it('takes an invitation\'s tokens off the address and opens the set-password page', async () => {
    vi.resetModules();
    const mod = await import('../../src/storage/supabase/client');
    const replaced = stubPage('https://school.example.org/Schola/#access_token=aaa&expires_in=3600&refresh_token=bbb&token_type=bearer&type=invite');
    mod.captureAuthLink();
    expect(mod.takePendingLink()).toEqual({ kind: 'tokens', accessToken: 'aaa', refreshToken: 'bbb', type: 'invite' });
    expect(replaced).toEqual(['https://school.example.org/Schola/#/reset-password']);
  });

  it('reads token_hash links from custom email templates', async () => {
    vi.resetModules();
    const mod = await import('../../src/storage/supabase/client');
    stubPage('https://school.example.org/Schola/#/reset-password?token_hash=pkce_abc&type=recovery');
    mod.captureAuthLink();
    expect(mod.takePendingLink()).toEqual({ kind: 'token-hash', tokenHash: 'pkce_abc', type: 'recovery' });
  });

  it('explains an expired link', async () => {
    vi.resetModules();
    const mod = await import('../../src/storage/supabase/client');
    const replaced = stubPage('https://school.example.org/Schola/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid');
    mod.captureAuthLink();
    expect(mod.takePendingLink()).toMatchObject({ kind: 'error', message: expect.stringContaining('expired') });
    expect(replaced[0]).toMatch(/#\/signin$/);
  });

  it('explains a failed link that comes back with the error in the query (PKCE links)', async () => {
    vi.resetModules();
    const mod = await import('../../src/storage/supabase/client');
    const replaced = stubPage('https://school.example.org/Schola/?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid&keep=1#/reset-password');
    mod.captureAuthLink();
    expect(mod.takePendingLink()).toMatchObject({ kind: 'error', message: expect.stringContaining('expired') });
    expect(replaced).toEqual(['https://school.example.org/Schola/?keep=1#/signin']);
  });

  it('leaves ordinary page addresses alone', () => {
    stubPage('https://school.example.org/Schola/#/admin');
    captureAuthLink();
    expect(takePendingLink()).toBeNull();
  });
});

describe('Supabase connector', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const config = (anonKey = ANON) => ({ kind: 'supabase' as const, supabase: { url: URL_OK, anonKey }, chosenAt: '2026-01-01T00:00:00.000Z' });

  function fakeServer(respond: () => Response | Promise<Response>) {
    vi.stubGlobal('fetch', vi.fn(async () => respond()));
  }

  it('is available everywhere and keeps the expected shape', () => {
    expect(connector.kind).toBe('supabase');
    expect(connector.available()).toBe(true);
    expect(typeof connector.testConnection).toBe('function');
  });

  it('refuses a service_role key before contacting anything', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await testSupabaseConnection(config(SERVICE))).toEqual({ ok: false, message: SECRET_KEY_MESSAGE });
    expect(f).not.toHaveBeenCalled();
  });

  it('reports success, missing tables, a wrong key, a paused project and a wrong address', async () => {
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    fakeServer(() => json(200, { installed: true, schemaVersion: SCHEMA_VERSION, hasSettings: false, hasAdmin: false }));
    expect(await testSupabaseConnection(config())).toMatchObject({ ok: true, message: expect.stringContaining('first administrator') });
    fakeServer(() => json(404, { code: 'PGRST202', message: 'Could not find the function public.schola_status' }));
    expect(await testSupabaseConnection(config())).toEqual({ ok: false, message: NOT_INSTALLED_MESSAGE });
    fakeServer(() => json(401, { message: 'Invalid API key', hint: 'Double check your Supabase `anon` or `service_role` API key.' }));
    expect(await testSupabaseConnection(config())).toMatchObject({ ok: false, message: expect.stringContaining('did not accept the key') });
    fakeServer(() => json(540, { message: 'Project paused' }));
    expect(await testSupabaseConnection(config())).toEqual({ ok: false, message: PAUSED_MESSAGE });
    fakeServer(() => { throw new TypeError('fetch failed'); });
    expect(await testSupabaseConnection(config())).toMatchObject({ ok: false, message: expect.stringContaining('could not reach that address') });
  });

  it('createStore refuses unusable settings with a plain message', () => {
    expect(() => connector.createStore(config(SERVICE))).toThrow(SECRET_KEY_MESSAGE);
  });
});
