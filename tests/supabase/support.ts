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

// ── A stand-in for Supabase's sign-in and file storage services ─────────────
// Only plain PostgREST runs in the test harness. These small fakes answer the
// requests supabase-js makes to /auth/v1 (password sign-in, sign-up, sign-out)
// and /storage/v1 (the "attachments" bucket), so that SupabaseAuth and the
// store's attached files can be used end to end. Tokens they hand out are
// signed with PostgREST's secret, so the database sees a real signed-in user.
// They check nothing else: Supabase's real services are NOT tested by them.

interface FakeLogin { sub: string; email: string; password: string; metadata: Record<string, unknown> }

export class FakeSupabaseServices {
  /** Logins by lower-case email address. */
  readonly logins = new Map<string, FakeLogin>();
  /** Files in the "attachments" bucket, by object name. */
  readonly files = new Map<string, Blob>();
  /** Like Supabase's "Confirm email": sign-up gives no session until the address is confirmed. */
  confirmEmail = false;
  /** Every request seen, as "METHOD /path" (for checks). */
  readonly seen: string[] = [];

  /** Makes a login (in auth.users) with a password; returns its id. */
  addLogin(email: string, password: string, sub?: string, metadata: Record<string, unknown> = {}): string {
    const id = sub ?? randomUUID();
    if (!sub) sql(`insert into auth.users (id, email, raw_user_meta_data) values ('${id}', '${email}', '${JSON.stringify(metadata)}'::jsonb)`);
    this.logins.set(email.toLowerCase(), { sub: id, email, password, metadata });
    return id;
  }

  /** A Schola account with these roles and a password to sign in with. */
  addAccount(roles: string[], email: string, password: string): string {
    const { sub } = makeAccount(roles, email);
    return this.addLogin(email, password, sub);
  }

  private session(l: FakeLogin): Record<string, unknown> {
    const now = Math.floor(Date.now() / 1000);
    const user = {
      id: l.sub, aud: 'authenticated', role: 'authenticated', email: l.email, email_confirmed_at: new Date().toISOString(),
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: l.metadata,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    return {
      access_token: makeJwt({ sub: l.sub, role: 'authenticated', email: l.email, user_metadata: l.metadata }),
      token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: `refresh-${l.sub}`, user,
    };
  }

  /** Answers a request to /auth/v1 or /storage/v1; null for anything else. */
  async handle(url: URL, init: RequestInit | undefined): Promise<Response | null> {
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = url.pathname;
    if (!path.startsWith('/auth/v1/') && !path.startsWith('/storage/v1/')) return null;
    this.seen.push(`${method} ${path}`);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    const body = () => (typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {});

    if (path === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const { email, password } = body() as { email?: string; password?: string };
      const l = this.logins.get(String(email ?? '').toLowerCase());
      if (!l || l.password !== password) return json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      return json(200, this.session(l));
    }
    if (path === '/auth/v1/signup') {
      const { email, password, data } = body() as { email?: string; password?: string; data?: Record<string, unknown> };
      if (this.logins.has(String(email ?? '').toLowerCase())) {
        return json(422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' });
      }
      this.addLogin(String(email), String(password), undefined, data ?? {});
      const l = this.logins.get(String(email).toLowerCase())!;
      if (this.confirmEmail) {
        return json(200, { id: l.sub, aud: 'authenticated', role: 'authenticated', email: l.email, user_metadata: l.metadata, confirmation_sent_at: new Date().toISOString() });
      }
      return json(200, this.session(l));
    }
    if (path === '/auth/v1/logout') return new Response(null, { status: 204 });

    const bucket = '/storage/v1/object/attachments';
    if (path === '/storage/v1/object/list/attachments' && method === 'POST') {
      const { limit = 100, offset = 0 } = body() as { limit?: number; offset?: number };
      const names = [...this.files.keys()].sort().slice(offset, offset + limit);
      return json(200, names.map(name => ({ name, id: `id-${name}`, metadata: { mimetype: this.files.get(name)!.type } })));
    }
    if (path === bucket && method === 'DELETE') {
      const { prefixes = [] } = body() as { prefixes?: string[] };
      const removed = prefixes.filter(p => this.files.delete(p));
      return json(200, removed.map(name => ({ name })));
    }
    if (path.startsWith(`${bucket}/`)) {
      const name = decodeURIComponent(path.slice(bucket.length + 1));
      if (method === 'GET') {
        const blob = this.files.get(name);
        return blob ? new Response(blob, { status: 200, headers: { 'Content-Type': blob.type } })
          : json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
      }
      if (method === 'POST' || method === 'PUT') {
        const form = init?.body;
        let file: Blob | null = null;
        if (form instanceof FormData) form.forEach(v => { if (typeof v !== 'string') file = v; });
        if (!file) return json(400, { statusCode: '400', error: 'invalid', message: 'No file' });
        this.files.set(name, file);
        return json(200, { Id: `id-${name}`, Key: `attachments/${name}` });
      }
    }
    return json(404, { message: `Not handled by the test stand-in: ${method} ${path}` });
  }
}

/**
 * A supabase-js client for the harness: the database through PostgREST,
 * sign-in and files through `services`. Starts signed out (the anon key).
 */
export function makeHarnessClient(services: FakeSupabaseServices): SupabaseClient {
  const base = POSTGREST_URL.replace(/\/+$/, '');
  const route: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const answered = await services.handle(new URL(url), init);
    if (answered) return answered;
    return fetch(url.replace(/^https?:\/\/schola\.test\/rest\/v1/, base), init);
  };
  return createClient('https://schola.test', anonToken(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: route },
  });
}

/** Empties every Schola table and every login (triggers off: also the "last administrator" guard). */
export function wipeDatabase(tables: string[]): void {
  sql(`begin;
       set local session_replication_role = replica;
       delete from public.app_users;
       delete from auth.users;
       ${tables.filter(t => t !== 'app_users').map(t => `delete from public.${t};`).join('\n')}
       commit;`);
}

/** A localStorage for tests that run without a browser. */
export class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length(): number { return this.items.size; }
  clear(): void { this.items.clear(); }
  getItem(key: string): string | null { return this.items.get(key) ?? null; }
  key(index: number): string | null { return [...this.items.keys()][index] ?? null; }
  removeItem(key: string): void { this.items.delete(key); }
  setItem(key: string, value: string): void { this.items.set(key, String(value)); }
}
