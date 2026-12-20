/**
 * Links from Supabase emails (invitations, password resets, email
 * confirmations). Kept apart from the Supabase library so that the app can
 * call captureAuthLink() first thing at start-up, before the router looks at
 * the page address, without loading the library.
 */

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

/** Replaces the page address without reloading: a new hash, and without the given query parameters. */
function replaceAddress(hash: string, dropParams: string[] = []): void {
  try {
    const url = new URL(globalThis.location.href);
    for (const k of dropParams) url.searchParams.delete(k);
    url.hash = hash;
    globalThis.history?.replaceState(globalThis.history.state, '', url.toString());
  } catch { /* not in a browser */ }
}

function linkError(p: URLSearchParams): PendingLink {
  return {
    kind: 'error',
    message: p.get('error_code') === 'otp_expired'
      ? 'That link has expired or was already used. Ask for a new one (on the sign-in screen, choose "Forgot password").'
      : `The link from the email did not work: ${p.get('error_description') ?? 'unknown error'}.`,
  };
}

const ERROR_PARAMS = ['error', 'error_code', 'error_description'];

/** Reads a Supabase email link from the page address (once per page load). */
export function captureAuthLink(): void {
  if (linkCaptured) return;
  linkCaptured = true;
  const loc = globalThis.location;
  if (!loc || typeof loc.hash !== 'string') return;
  // A failed link can also come back as ".../?error=...&error_code=otp_expired#/reset-password".
  const search = typeof loc.search === 'string' ? loc.search.replace(/^\?/, '') : '';
  if (search && /(^|&)(error_code|error_description)=/.test(search)) {
    pendingLink = linkError(new URLSearchParams(search));
    replaceAddress('#/signin', ERROR_PARAMS);
    return;
  }
  const hash = loc.hash.replace(/^#/, '');
  if (!hash) return;
  if (/^(access_token|error|error_code|error_description)=/.test(hash) || /&(access_token|error_description)=/.test(hash)) {
    const p = new URLSearchParams(hash);
    if (p.get('error') || p.get('error_description') || p.get('error_code')) {
      pendingLink = linkError(p);
      replaceAddress('#/signin');
      return;
    }
    const accessToken = p.get('access_token');
    const refreshToken = p.get('refresh_token');
    if (accessToken && refreshToken) {
      const type = p.get('type') ?? '';
      pendingLink = { kind: 'tokens', accessToken, refreshToken, type };
      replaceAddress(type === 'invite' || type === 'recovery' ? '#/reset-password' : '#/admin');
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
    if (tokenHash || code) replaceAddress('#/reset-password');
  }
}

/** The captured link, once (SupabaseAuth uses it to sign in). */
export function takePendingLink(): PendingLink | null {
  const link = pendingLink;
  pendingLink = null;
  return link;
}
