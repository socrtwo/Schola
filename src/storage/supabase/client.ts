/**
 * The Supabase client Schola uses, one per project and key, shared by the
 * data store, sign-in and the public pages (so that they share one session).
 *
 * Only the project's public key (the "anon" key, or a "publishable" key) may
 * be used here. The service_role / secret key bypasses every permission check
 * and must never be put into Schola: checkSettings() refuses it.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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
  'using Schola could read and change everything. In Supabase, open Project Settings → API and copy the anon ' +
  '(public) key, or a publishable key, instead.';

/** Checks the Project URL and key before they are saved or used. Never accepts a secret key. */
export function checkSettings(s: Partial<SupabaseSettings> | null | undefined): CheckResult {
  const url = normalizeUrl(s?.url ?? '');
  const anonKey = String(s?.anonKey ?? '').trim();
  if (!url) return { ok: false, message: 'Enter the Project URL from Supabase (Project Settings → API). It looks like https://abcdefghijklmnop.supabase.co.' };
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
  if (!anonKey) return { ok: false, message: 'Enter the project\'s anon (public) key from Supabase (Project Settings → API).' };
  if (/^sb_secret_/i.test(anonKey)) return { ok: false, message: SECRET_KEY_MESSAGE };
  if (/^sb_publishable_/i.test(anonKey)) return { ok: true, url, anonKey };
  const payload = decodeJwtPayload(anonKey);
  if (!payload) {
    return { ok: false, message: 'That does not look like a Supabase API key. Copy the anon (public) key again from Project Settings → API; it is a long text in three parts separated by dots.' };
  }
  if (payload.role === 'service_role' || payload.role === 'supabase_admin') return { ok: false, message: SECRET_KEY_MESSAGE };
  if (payload.role !== 'anon') {
    return { ok: false, message: 'That key is not the anon (public) key. Copy the anon (public) key from Project Settings → API.' };
  }
  return { ok: true, url, anonKey };
}

/** The web address emails should send people back to, or undefined in the desktop and phone apps. */
export function webBaseUrl(loc: Pick<Location, 'protocol' | 'origin' | 'pathname'> | undefined = globalThis.location): string | undefined {
  if (!loc || (loc.protocol !== 'https:' && loc.protocol !== 'http:')) return undefined;
  return `${loc.origin}${loc.pathname}`;
}

// ── Links from Supabase emails ───────────────────────────────────────────────
// Schola's pages use addresses like ".../Schola/#/admin". Supabase's own links
// can arrive as "#access_token=...&type=invite" (invitations), which would
// replace the page address, or as "#/reset-password?token_hash=...&type=recovery"
// (custom email templates). These are read and taken off the address before
// the Supabase client starts, and SupabaseAuth finishes signing in with them.

export type PendingLink =
  | { kind: 'tokens'; accessToken: string; refreshToken: string; type: string }
  | { kind: 'token-hash'; tokenHash: string; type: string }
  | { kind: 'code'; code: string }
  | { kind: 'error'; message: string };

let pendingLink: PendingLink | null = null;
let linkCaptured = false;

function replaceHash(hash: string): void {
  try {
    const url = new URL(globalThis.location.href);
    url.hash = hash;
    globalThis.history?.replaceState(globalThis.history.state, '', url.toString());
  } catch { /* not in a browser */ }
}

/** Reads a Supabase email link from the page address (once per page load). */
export function captureAuthLink(): void {
  if (linkCaptured) return;
  linkCaptured = true;
  const loc = globalThis.location;
  if (!loc || typeof loc.hash !== 'string') return;
  const hash = loc.hash.replace(/^#/, '');
  if (!hash) return;
  if (/^(access_token|error|error_code|error_description)=/.test(hash) || /&(access_token|error_description)=/.test(hash)) {
    const p = new URLSearchParams(hash);
    if (p.get('error') || p.get('error_description') || p.get('error_code')) {
      const expired = p.get('error_code') === 'otp_expired';
      pendingLink = {
        kind: 'error',
        message: expired
          ? 'That link has expired or was already used. Ask for a new one (on the sign-in screen, choose "Forgot password").'
          : `The link from the email did not work: ${p.get('error_description') ?? 'unknown error'}.`,
      };
      replaceHash('#/signin');
      return;
    }
    const accessToken = p.get('access_token');
    const refreshToken = p.get('refresh_token');
    if (accessToken && refreshToken) {
      const type = p.get('type') ?? '';
      pendingLink = { kind: 'tokens', accessToken, refreshToken, type };
      replaceHash(type === 'invite' || type === 'recovery' ? '#/reset-password' : '#/admin');
    }
    return;
  }
  const q = hash.indexOf('?');
  if (q >= 0 && hash.slice(0, q) === '/reset-password') {
    const p = new URLSearchParams(hash.slice(q + 1));
    const tokenHash = p.get('token_hash');
    const code = p.get('code');
    if (tokenHash) pendingLink = { kind: 'token-hash', tokenHash, type: p.get('type') ?? 'recovery' };
    else if (code) pendingLink = { kind: 'code', code };
    if (tokenHash || code) replaceHash('#/reset-password');
  }
}

/** The captured link, once (SupabaseAuth uses it to sign in). */
export function takePendingLink(): PendingLink | null {
  const link = pendingLink;
  pendingLink = null;
  return link;
}

// ── Clients ──────────────────────────────────────────────────────────────────

const clients = new Map<string, SupabaseClient>();

/** The shared client for these settings (settings must have passed checkSettings). */
export function getClient(settings: SupabaseSettings): SupabaseClient {
  const url = normalizeUrl(settings.url);
  const key = `${url}\n${settings.anonKey}`;
  let client = clients.get(key);
  if (!client) {
    captureAuthLink();
    client = createClient(url, settings.anonKey, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      global: { headers: { 'x-client-info': 'schola' } },
    });
    clients.set(key, client);
  }
  return client;
}

/** A client that keeps no session, for checking settings before they are saved. */
export function makeTestClient(settings: SupabaseSettings): SupabaseClient {
  return createClient(normalizeUrl(settings.url), settings.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { 'x-client-info': 'schola' } },
  });
}
