/**
 * Helpers for the Supabase tests that need a real database. They run only when
 * tests/supabase/run-db-tests.sh (or you) sets:
 *   SCHOLA_TEST_DATABASE_URL   a PostgreSQL database with the Supabase stand-in,
 *                              the migrations and the test helpers applied
 *   SCHOLA_TEST_PSQL           the psql program (default: psql)
 *   SCHOLA_TEST_POSTGREST_URL  PostgREST serving that database
 *   SCHOLA_TEST_JWT_SECRET     PostgREST's JWT secret
 * Nothing here talks to a real Supabase project.
 */
import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const DB_URL = process.env.SCHOLA_TEST_DATABASE_URL ?? '';
export const PSQL = process.env.SCHOLA_TEST_PSQL || 'psql';
export const POSTGREST_URL = process.env.SCHOLA_TEST_POSTGREST_URL ?? '';
export const JWT_SECRET = process.env.SCHOLA_TEST_JWT_SECRET ?? '';

export const HAS_DB = DB_URL !== '';
export const HAS_POSTGREST = HAS_DB && POSTGREST_URL !== '' && JWT_SECRET !== '';

export const NO_DB_MESSAGE =
  'skipped: no test database (run tests/supabase/run-db-tests.sh, or set SCHOLA_TEST_DATABASE_URL)';
export const NO_POSTGREST_MESSAGE =
  'skipped: no PostgREST (run tests/supabase/run-db-tests.sh with POSTGREST_BIN set, or set SCHOLA_TEST_POSTGREST_URL and SCHOLA_TEST_JWT_SECRET)';

/** Runs SQL as the database owner and returns psql's unaligned output. */
export function sql(text: string): string {
  // The statement goes in on standard input: long case lists are too big for a command-line argument.
  return execFileSync(PSQL, [DB_URL, '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-f', '-'], {
    input: text,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

/** Runs a query returning one JSON value per row (use `select to_jsonb(...)`). */
export function sqlJson<T = unknown>(text: string): T[] {
  const out = sql(text);
  return out ? out.split('\n').map(line => JSON.parse(line) as T) : [];
}

function b64url(s: string | Buffer): string {
  return Buffer.from(s).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** A token like Supabase Auth issues (HS256, signed with PostgREST's test secret). */
export function makeJwt(claims: Record<string, unknown>): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, ...claims }));
  const sig = createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest();
  return `${header}.${payload}.${b64url(sig)}`;
}

/**
 * A supabase-js client pointed at plain PostgREST: requests to /rest/v1/... go
 * to PostgREST's root, and every request carries `token`.
 */
export function makeTestClient(token: string): SupabaseClient {
  const base = POSTGREST_URL.replace(/\/+$/, '');
  const rewrite: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return fetch(url.replace(/^https?:\/\/schola\.test\/rest\/v1/, base), init);
  };
  return createClient('https://schola.test', token, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: rewrite },
  });
}

/** A sign-in login with a Schola account with these roles; returns its token. */
export function makeAccount(roles: string[], email = `user-${randomUUID().slice(0, 8)}@example.org`): { sub: string; token: string } {
  const sub = sql(`select schola_test.make_user('${email}', '${JSON.stringify(roles)}'::jsonb)`);
  return { sub, token: makeJwt({ sub, role: 'authenticated', email }) };
}

export const anonToken = (): string => makeJwt({ role: 'anon' });
