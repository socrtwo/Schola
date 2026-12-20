/**
 * SupabaseAuth with a fake Supabase client: who counts as signed in, the
 * first administrator, password resets, adding accounts through the Edge
 * Function, and the messages people see.
 */
import { describe, expect, it } from 'vitest';
import { DomainError, PermissionError, ValidationError } from '../../src/core/errors';
import {
  FUNCTION_MISSING_MESSAGE, GATEWAY_REFUSED_MESSAGE, NO_ACCOUNT_MESSAGE, SupabaseAuth, TURNED_OFF_MESSAGE, WRONG_PASSWORD_MESSAGE,
} from '../../src/storage/supabase/auth';

const UID = '00000000-0000-4000-8000-0000000000aa';
const APP_ID = '00000000-0000-4000-8000-0000000000bb';

interface Account { id: string; email: string; display_name: string; roles: unknown; active: boolean; presenter_id: string | null }

function session(meta: Record<string, unknown> = {}) {
  return { access_token: 't', refresh_token: 'r', user: { id: UID, email: 'pat@example.org', user_metadata: meta } };
}

function fakeClient(opts: {
  account?: Account | null;
  password?: string;
  signUpSession?: boolean;
  claim?: { error?: { code: string; message: string } };
  invoke?: (body: unknown) => { data?: unknown; error?: unknown };
  updateError?: { code: string; message: string };
  meta?: Record<string, unknown>;
  hasAdmin?: boolean;
} = {}) {
  let current: ReturnType<typeof session> | null = null;
  let account = opts.account === undefined ? null : opts.account;
  const log: string[] = [];
  const listeners: ((e: string, s: unknown) => void)[] = [];
  const client = {
    auth: {
      onAuthStateChange: (cb: (e: string, s: unknown) => void) => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
      getSession: async () => ({ data: { session: current }, error: null }),
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        log.push(`signIn ${email}`);
        if (password !== (opts.password ?? 'right password')) return { data: { session: null }, error: { message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 } };
        current = session(opts.meta);
        return { data: { session: current }, error: null };
      },
      signOut: async () => { log.push('signOut'); current = null; return { error: null }; },
      resetPasswordForEmail: async (email: string, o: unknown) => { log.push(`reset ${email} ${JSON.stringify(o)}`); return { data: {}, error: null }; },
      updateUser: async (u: unknown) => { log.push(`updateUser ${JSON.stringify(u)}`); return { data: {}, error: null }; },
      signUp: async (a: { email: string; options: { data: Record<string, unknown> } }) => {
        log.push(`signUp ${a.email} ${JSON.stringify(a.options.data)}`);
        if (opts.signUpSession === false) return { data: { session: null, user: {} }, error: null };
        current = session(a.options.data);
        return { data: { session: current, user: current.user }, error: null };
      },
      setSession: async () => ({ data: {}, error: null }),
      exchangeCodeForSession: async () => ({ data: {}, error: null }),
      verifyOtp: async () => ({ data: {}, error: null }),
    },
    from: (table: string) => {
      const q = {
        _op: 'select', _payload: undefined as unknown,
        select() { return q; },
        update(p: unknown) { q._op = 'update'; q._payload = p; return q; },
        eq() { return q; },
        async maybeSingle() { return { data: account, error: null, status: 200 }; },
        then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
          log.push(`${q._op} ${table} ${JSON.stringify(q._payload)}`);
          if (q._op === 'update' && opts.updateError) return Promise.resolve({ data: null, error: opts.updateError, status: 400 }).then(resolve, reject);
          return Promise.resolve({ data: account ? [{ id: account.id }] : [], error: null, status: 200 }).then(resolve, reject);
        },
      };
      return q;
    },
    rpc: async (fn: string, args: unknown) => {
      log.push(`rpc ${fn} ${JSON.stringify(args ?? null)}`);
      if (fn === 'schola_status') return { data: { installed: true, hasAdmin: opts.hasAdmin ?? false }, error: null, status: 200 };
      if (fn === 'claim_first_admin') {
        if (opts.claim?.error) return { data: null, error: opts.claim.error, status: 400 };
        account = { id: APP_ID, email: 'pat@example.org', display_name: 'Pat', roles: ['admin'], active: true, presenter_id: null };
        return { data: APP_ID, error: null, status: 200 };
      }
      return { data: null, error: null, status: 200 };
    },
    functions: {
      invoke: async (_name: string, o: { body: unknown }) => {
        log.push(`invoke ${JSON.stringify(o.body)}`);
        return opts.invoke ? opts.invoke(o.body) : { data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request' } };
      },
    },
  };
  return { client: client as never, log, setAccount: (a: Account | null) => { account = a; } };
}

const staff = (over: Partial<Account> = {}): Account => ({
  id: APP_ID, email: 'pat@example.org', display_name: 'Pat Example', roles: ['registrar', 'not-a-role'], active: true, presenter_id: null, ...over,
});

const BASE = 'https://school.example.org/Schola/';

describe('SupabaseAuth', () => {
  it('is enforced and signs in with a password, as the app_users account', async () => {
    const { client } = fakeClient({ account: staff() });
    const auth = new SupabaseAuth(client, { baseUrl: BASE });
    await auth.ready;
    expect(auth.enforced).toBe(true);
    expect(auth.current()).toBeNull();
    const seen: unknown[] = [];
    auth.onChange(u => seen.push(u));
    const user = await auth.signIn(' pat@example.org ', 'right password');
    expect(user).toEqual({ userId: APP_ID, email: 'pat@example.org', displayName: 'Pat Example', roles: ['registrar'], presenterId: null });
    expect(auth.current()).toEqual(user);
    expect(seen).toEqual([user]);
  });

  it('explains a wrong password', async () => {
    const auth = new SupabaseAuth(fakeClient({ account: staff() }).client, { baseUrl: BASE });
    await expect(auth.signIn('pat@example.org', 'wrong')).rejects.toEqual(new DomainError('sign-in-failed', WRONG_PASSWORD_MESSAGE));
  });

  it('signs out a login that has no Schola account, or a turned-off one, and says why', async () => {
    const none = fakeClient({ account: null });
    const a1 = new SupabaseAuth(none.client, { baseUrl: BASE });
    await expect(a1.signIn('pat@example.org', 'right password')).rejects.toMatchObject({ code: 'no-account', message: NO_ACCOUNT_MESSAGE });
    expect(none.log).toContain('signOut');
    expect(a1.notice).toBe(NO_ACCOUNT_MESSAGE);
    const off = fakeClient({ account: staff({ active: false }) });
    const a2 = new SupabaseAuth(off.client, { baseUrl: BASE });
    await expect(a2.signIn('pat@example.org', 'right password')).rejects.toMatchObject({ message: TURNED_OFF_MESSAGE });
    expect(a2.current()).toBeNull();
  });

  it('creates the first administrator: sign up, then claim_first_admin', async () => {
    const f = fakeClient({ account: null });
    const auth = new SupabaseAuth(f.client, { baseUrl: BASE });
    const user = await auth.createFirstAdmin({ email: 'pat@example.org', displayName: 'Pat', password: 'a long password' });
    expect(user.roles).toEqual(['admin']);
    expect(f.log).toContain('signUp pat@example.org {"schola_first_admin":true,"display_name":"Pat"}');
    expect(f.log).toContain('rpc claim_first_admin {"display_name":"Pat"}');
  });

  it('first administrator with "Confirm email" on: explains, and claims at the first sign-in', async () => {
    const f = fakeClient({ account: null, signUpSession: false, meta: { schola_first_admin: true, display_name: 'Pat' } });
    const auth = new SupabaseAuth(f.client, { baseUrl: BASE });
    await expect(auth.createFirstAdmin({ email: 'pat@example.org', displayName: 'Pat', password: 'a long password' }))
      .rejects.toMatchObject({ code: 'confirm-email', message: expect.stringContaining('pat@example.org') });
    const user = await auth.signIn('pat@example.org', 'right password');
    expect(user.roles).toEqual(['admin']);
  });

  it('refuses a second first administrator', async () => {
    const auth = new SupabaseAuth(fakeClient({ hasAdmin: true }).client, { baseUrl: BASE });
    await expect(auth.createFirstAdmin({ email: 'x@example.org', displayName: 'X', password: 'a long password' }))
      .rejects.toMatchObject({ code: 'admin-exists' });
  });

  it('password reset links come back to #/reset-password on the web, and to the Site URL elsewhere', async () => {
    const web = fakeClient();
    await new SupabaseAuth(web.client, { baseUrl: BASE }).requestPasswordReset('pat@example.org');
    expect(web.log).toContain(`reset pat@example.org {"redirectTo":"${BASE}#/reset-password"}`);
    const desktop = fakeClient();
    await new SupabaseAuth(desktop.client, { baseUrl: undefined }).requestPasswordReset('pat@example.org');
    expect(desktop.log).toContain('reset pat@example.org {}');
  });

  it('completing a reset needs the session from the link', async () => {
    const auth = new SupabaseAuth(fakeClient({ account: staff() }).client, { baseUrl: BASE });
    await expect(auth.completePasswordReset('new password!')).rejects.toMatchObject({ code: 'link-expired' });
  });

  it('changing a password checks the current one', async () => {
    const f = fakeClient({ account: staff() });
    const auth = new SupabaseAuth(f.client, { baseUrl: BASE });
    await auth.signIn('pat@example.org', 'right password');
    await expect(auth.changePassword('wrong', 'new password!')).rejects.toBeInstanceOf(ValidationError);
    await auth.changePassword('right password', 'new password!');
    expect(f.log).toContain('updateUser {"password":"new password!"}');
  });

  it('adds accounts through the admin-users Edge Function, and explains when it is not deployed', async () => {
    const row = { id: '00000000-0000-4000-8000-0000000000cc', version: 1, created_at: '2026-01-01T00:00:00+00:00', updated_at: '2026-01-01T00:00:00+00:00', extra: {}, email: 'new@example.org', display_name: 'New Person', roles: ['treasurer'], active: true, presenter_id: null, last_sign_in_at: null };
    const ok = fakeClient({ invoke: () => ({ data: { user: row } }) });
    const auth = new SupabaseAuth(ok.client, { baseUrl: BASE });
    const created = await auth.createUser({ email: 'new@example.org', displayName: 'New Person', roles: ['treasurer'] });
    expect(created).toMatchObject({ id: row.id, email: 'new@example.org', displayName: 'New Person', roles: ['treasurer'], active: true, createdAt: '2026-01-01T00:00:00.000Z' });
    expect(ok.log.find(l => l.startsWith('invoke'))).toBe(`invoke {"action":"create","email":"new@example.org","displayName":"New Person","roles":["treasurer"],"presenterId":null,"redirectTo":"${BASE}"}`);
    const missing = new SupabaseAuth(fakeClient().client, { baseUrl: BASE });
    await expect(missing.createUser({ email: 'n@example.org', displayName: 'N', roles: ['reports'] }))
      .rejects.toEqual(new DomainError('function-missing', FUNCTION_MISSING_MESSAGE));
    const denied = new SupabaseAuth(fakeClient({
      invoke: () => ({ error: { name: 'FunctionsHttpError', message: 'x', context: new Response(JSON.stringify({ error: 'Only a Schola administrator can add accounts.' }), { status: 403 }) } }),
    }).client, { baseUrl: BASE });
    await expect(denied.createUser({ email: 'n@example.org', displayName: 'N', roles: ['reports'] }))
      .rejects.toEqual(new PermissionError('Only a Schola administrator can add accounts.'));
    const gateway = new SupabaseAuth(fakeClient({
      invoke: () => ({ error: { name: 'FunctionsHttpError', message: 'x', context: new Response(JSON.stringify({ msg: 'Invalid JWT' }), { status: 401 }) } }),
    }).client, { baseUrl: BASE });
    await expect(gateway.createUser({ email: 'n@example.org', displayName: 'N', roles: ['reports'] }))
      .rejects.toEqual(new PermissionError(GATEWAY_REFUSED_MESSAGE));
  });

  it('roles and turning accounts off are protected by the database (last administrator)', async () => {
    const f = fakeClient({ account: staff(), updateError: { code: 'SCH01', message: 'Schola needs at least one active administrator who can sign in.' } });
    const auth = new SupabaseAuth(f.client, { baseUrl: BASE });
    await expect(auth.setActive(APP_ID, false)).rejects.toMatchObject({ code: 'last-admin' });
    const g = fakeClient({ account: staff() });
    await new SupabaseAuth(g.client, { baseUrl: BASE }).setRoles(APP_ID, ['treasurer']);
    expect(g.log).toContain('update app_users {"roles":["treasurer"],"extra":{"$patch":true,"set":{},"unset":["roles"]}}');
  });
});
