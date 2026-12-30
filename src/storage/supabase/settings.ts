/**
 * Checks the Project URL and public key of a Supabase project. Kept apart from
 * ./client so that the start-up code can use it without loading supabase-js.
 */
export interface SupabaseSettings {
  url: string;
  anonKey: string;
}

export type CheckResult = { ok: true; url: string; anonKey: string } | { ok: false; message: string };

/** The project URL as Supabase shows it, without a trailing slash or a pasted "/rest/v1". */
export function normalizeUrl(url: string): string {
  return String(url ?? '').trim().replace(/\/+$/, '').replace(/\/(rest|auth|storage|functions)\/v1$/, '').replace(/\/+$/, '');
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const json = typeof atob === 'function'
      ? atob(padded)
      : (globalThis as { Buffer?: { from(s: string, e: string): { toString(e: string): string } } }).Buffer?.from(padded, 'base64').toString('binary') ?? '';
    const v = JSON.parse(json) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const SECRET_KEY_MESSAGE =
  'This is the service_role (secret) key. Never put it into Schola: it skips every permission check, so anyone ' +
  'using Schola could read and change everything. In Supabase, open Project Settings → API Keys and copy the ' +
  'publishable (public) key instead.';

/** Checks the Project URL and key before they are saved or used. Never accepts a secret key. */
export function checkSettings(s: Partial<SupabaseSettings> | null | undefined): CheckResult {
  const url = normalizeUrl(s?.url ?? '');
  const anonKey = String(s?.anonKey ?? '').trim();
  if (!url) return { ok: false, message: 'Enter the Project URL from Supabase (choose Connect at the top of your project). It looks like https://abcdefghijklmnop.supabase.co.' };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, message: 'The Project URL does not look right. It should look like https://abcdefghijklmnop.supabase.co.' };
  }
  const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:')) {
    return { ok: false, message: 'The Project URL should start with https://, for example https://abcdefghijklmnop.supabase.co.' };
  }
  if (!anonKey) return { ok: false, message: 'Enter the project\'s publishable (public) key from Supabase (choose Connect at the top of your project).' };
  if (/^sb_secret_/i.test(anonKey)) return { ok: false, message: SECRET_KEY_MESSAGE };
  if (/^sb_publishable_/i.test(anonKey)) return { ok: true, url, anonKey };
  const payload = decodeJwtPayload(anonKey);
  if (!payload) {
    return { ok: false, message: 'That does not look like a Supabase API key. Copy the publishable (public) key again: it starts with sb_publishable_. In older projects it is the “anon public” key, a long text in three parts separated by dots.' };
  }
  if (payload.role === 'service_role' || payload.role === 'supabase_admin') return { ok: false, message: SECRET_KEY_MESSAGE };
  if (payload.role !== 'anon') {
    return { ok: false, message: 'That key is not the public one. Copy the publishable (or “anon public”) key from Project Settings → API Keys.' };
  }
  return { ok: true, url, anonKey };
}
