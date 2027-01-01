// Schola's "admin-users" Edge Function (Deno, runs inside Supabase).
//
// Adds a staff account: creates the Supabase login (with a starting password,
// or by sending Supabase's invitation email) and the matching row in
// public.app_users with the chosen roles. Only a signed-in Schola user whose
// roles include "users.manage" may call it, and only an administrator can add
// another administrator; the database itself answers both questions for the
// caller's token.
//
// Creating logins needs the project's secret key (service_role in older
// projects). Supabase gives it to Edge Functions by itself; it never leaves
// Supabase and must never be put into the Schola app.
//
// Deploy (see docs/SUPABASE-SETUP.md):  supabase functions deploy admin-users

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const USER_COLUMNS = 'id,version,created_at,updated_at,extra,email,display_name,roles,active,presenter_id,last_sign_in_at';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function refuse(status: number, code: string, error: string): Response {
  return reply(status, { code, error });
}

// Projects have new keys (a list, as JSON) and, for a while, the older single ones.
function projectKey(list: string, older: string): string | undefined {
  try {
    const keys = JSON.parse(Deno.env.get(list) ?? '{}') as Record<string, string>;
    const key = keys.default ?? Object.values(keys)[0];
    if (typeof key === 'string' && key) return key;
  } catch { /* not there, or not a list */ }
  return Deno.env.get(older);
}

interface CreateRequest {
  action?: string;
  email?: unknown;
  displayName?: unknown;
  roles?: unknown;
  presenterId?: unknown;
  password?: unknown;
  redirectTo?: unknown;
}

// deno-lint-ignore no-explicit-any
type Client = any;

async function findLoginByEmail(admin: Client, email: string): Promise<{ id: string } | null> {
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = (data?.users ?? []) as { id: string; email?: string }[];
    const found = users.find(u => (u.email ?? '').toLowerCase() === email);
    if (found) return found;
    if (users.length < 1000) return null;
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return refuse(405, 'method', 'Use POST.');

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = projectKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
  const serviceKey = projectKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return refuse(500, 'not-configured', 'The admin-users function is missing its Supabase settings.');

  const authorization = req.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S+/.test(authorization)) return refuse(401, 'signed-out', 'Please sign in again.');

  // Who is asking? The database answers with the caller's own token.
  const caller = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const allowed = await caller.rpc('schola_has_permission', { p: 'users.manage' });
  if (allowed.error) return refuse(401, 'signed-out', 'Please sign in again.');
  if (allowed.data !== true) return refuse(403, 'not-allowed', 'Your account is not allowed to add accounts.');

  let body: CreateRequest;
  try {
    body = await req.json();
  } catch {
    return refuse(400, 'bad-request', 'The request was not understood.');
  }
  if (body.action !== 'create') return refuse(400, 'bad-request', 'Unknown action.');

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 200) : '';
  const presenterId = typeof body.presenterId === 'string' && UUID_RE.test(body.presenterId) ? body.presenterId : null;
  const password = typeof body.password === 'string' && body.password !== '' ? body.password : null;
  let redirectTo: string | undefined;
  if (typeof body.redirectTo === 'string' && /^https?:\/\//.test(body.redirectTo)) redirectTo = body.redirectTo;
  if (!EMAIL_RE.test(email) || email.length > 254) return refuse(400, 'bad-email', 'That email address does not look right.');
  if (!Array.isArray(body.roles) || body.roles.length === 0) return refuse(400, 'no-roles', 'Choose at least one role.');

  const known = await caller.from('schola_roles').select('role');
  if (known.error) return refuse(500, 'roles', 'Could not read the list of roles.');
  const knownRoles = new Set((known.data ?? []).map((r: { role: string }) => r.role));
  const roles = [...new Set(body.roles.filter((r): r is string => typeof r === 'string'))];
  const unknown = roles.filter(r => !knownRoles.has(r));
  if (unknown.length) return refuse(400, 'bad-roles', `Unknown role: ${unknown.join(', ')}.`);
  if (roles.includes('admin')) {
    // Of all roles only the administrator's holds storage.manage.
    const isAdmin = await caller.rpc('schola_has_permission', { p: 'storage.manage' });
    if (isAdmin.data !== true) return refuse(403, 'not-allowed', 'Only an administrator can make someone an administrator.');
  }
  if (roles.includes('presenter') && !presenterId) {
    return refuse(400, 'no-presenter', 'A presenter account must be linked to a presenter record.');
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // 1. The login.
  let loginId: string;
  const created = password
    ? await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: displayName } })
    : await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data: { display_name: displayName } });
  if (created.error) {
    const status = (created.error as { status?: number }).status;
    const code = (created.error as { code?: string }).code ?? '';
    if (code === 'email_exists' || code === 'user_already_exists' || status === 422) {
      const existing = await findLoginByEmail(admin, email);
      if (!existing) return refuse(409, 'account-exists', 'There is already a login with this email address.');
      loginId = existing.id;
    } else if (code === 'weak_password') {
      return refuse(400, 'weak-password', `Supabase did not accept the starting password: ${created.error.message}`);
    } else if (status === 429 || code.startsWith('over_')) {
      return refuse(429, 'too-many', 'Too many emails were sent in a short time. Please wait a while, or give a starting password instead.');
    } else {
      return refuse(500, 'auth', `Supabase could not create the login: ${created.error.message}`);
    }
  } else {
    loginId = created.data.user.id;
  }

  // 2. The Schola account, linked to the login.
  const linked = await admin.from('app_users').select('id').eq('auth_user_id', loginId).maybeSingle();
  if (linked.error) return refuse(500, 'database', linked.error.message);
  if (linked.data) return refuse(409, 'already-a-user', 'This person already has a Schola account. Change their roles on the Users screen.');

  const fields = { email, display_name: displayName || email, roles, active: true, presenter_id: presenterId, auth_user_id: loginId };
  const unlinked = await admin.from('app_users').select('id').is('auth_user_id', null).ilike('email', email)
    .order('created_at', { ascending: true }).limit(1);
  if (unlinked.error) return refuse(500, 'database', unlinked.error.message);
  const write = unlinked.data?.length
    ? admin.from('app_users').update(fields).eq('id', unlinked.data[0].id).select(USER_COLUMNS).single()
    : admin.from('app_users').insert({ ...fields, last_sign_in_at: null, extra: {} }).select(USER_COLUMNS).single();
  const saved = await write;
  if (saved.error) return refuse(500, 'database', saved.error.message);
  return reply(200, { user: saved.data, invited: !password });
});
