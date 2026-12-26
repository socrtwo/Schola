/**
 * The Supabase client Schola uses, one per project and key, shared by the
 * data store, sign-in and the public pages (so that they share one session).
 *
 * Only the project's public key (the "anon" key, or a "publishable" key) may
 * be used here. The service_role / secret key bypasses every permission check
 * and must never be put into Schola: checkSettings() refuses it.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { captureAuthLink } from './authLink';
import { normalizeUrl, type SupabaseSettings } from './settings';

export { captureAuthLink, takePendingLink, type PendingLink } from './authLink';
export { SECRET_KEY_MESSAGE, checkSettings, normalizeUrl, type CheckResult, type SupabaseSettings } from './settings';

/** The web address emails should send people back to, or undefined in the desktop and phone apps. */
export function webBaseUrl(loc: Pick<Location, 'protocol' | 'origin' | 'pathname'> | undefined = globalThis.location): string | undefined {
  if (!loc || (loc.protocol !== 'https:' && loc.protocol !== 'http:')) return undefined;
  return `${loc.origin}${loc.pathname}`;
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
