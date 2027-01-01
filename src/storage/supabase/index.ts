/**
 * Supabase storage mode: Schola's data in a Supabase project (PostgreSQL),
 * shared by several people on different devices, with the database checking
 * every request against the signed-in person's roles. Setup for the school's
 * administrator: docs/SUPABASE-SETUP.md.
 */
import { StorageError } from '../../core/errors';
import type { StorageConfig } from '../../core/store';
import type { ConnectorModule } from '../registry';
import { SupabaseAuth } from './auth';
import { checkSettings, getClient, makeTestClient, type SupabaseSettings } from './client';
import { NOT_INSTALLED_MESSAGE, PAUSED_MESSAGE, isNetworkFailure, looksPaused, type SupabaseErrorLike } from './errors';
import { SupabasePublicApi } from './publicApi';
import { SupabaseMail } from './mail';
import { OUTDATED_MESSAGE, SCHEMA_VERSION } from './schemaVersion';
import { SupabaseStore } from './store';

/** The settings from a StorageConfig, checked (never a secret key). Throws StorageError('not-ready') if unusable. */
function settingsFrom(config: StorageConfig): SupabaseSettings {
  const check = checkSettings(config.supabase);
  if (!check.ok) throw new StorageError('not-ready', check.message, 'supabase');
  return { url: check.url, anonKey: check.anonKey };
}

/**
 * Plain-language result of trying a Project URL and key (used by the setup
 * wizard and Data & storage). When the connection works, `needsFirstAdmin`
 * says whether the project still needs its first administrator.
 */
export async function testSupabaseConnection(config: StorageConfig): Promise<{ ok: boolean; message: string; needsFirstAdmin?: boolean }> {
  const check = checkSettings(config.supabase);
  if (!check.ok) return { ok: false, message: check.message };
  let res: { data: unknown; error: SupabaseErrorLike | null; status: number };
  try {
    res = await makeTestClient(check).rpc('schola_status') as typeof res;
  } catch (err) {
    res = { data: null, error: { message: err instanceof Error ? err.message : String(err) }, status: 0 };
  }
  const e = res.error;
  if (e) {
    const text = `${e.message ?? ''} ${e.hint ?? ''}`;
    if (isNetworkFailure(res.status, e)) {
      return { ok: false, message: 'Schola could not reach that address. Check the Project URL (it looks like https://abcdefghijklmnop.supabase.co) and the internet connection.' };
    }
    if (looksPaused(res.status, e)) return { ok: false, message: PAUSED_MESSAGE };
    if (/Invalid API key|No API key|apikey|JWS|JWT|signature/i.test(text) || res.status === 401) {
      return { ok: false, message: 'Supabase did not accept the key. Copy the publishable (public) key again from Project Settings → API Keys, and check that it belongs to this project.' };
    }
    if (e.code === 'PGRST202' || e.code === '42883' || e.code === 'PGRST205' || res.status === 404 && (e.code ?? '').startsWith('PGRST')) {
      return { ok: false, message: NOT_INSTALLED_MESSAGE };
    }
    if (res.status === 404) {
      return { ok: false, message: 'That address does not look like a Supabase project. Copy the Project URL again: choose Connect at the top of your project in Supabase.' };
    }
    return { ok: false, message: `Supabase answered with a problem: ${e.message ?? 'unknown error'}.` };
  }
  const s = (res.data ?? {}) as { installed?: boolean; schemaVersion?: number; hasSettings?: boolean; hasAdmin?: boolean };
  if (!s.installed) return { ok: false, message: NOT_INSTALLED_MESSAGE };
  if ((s.schemaVersion ?? 0) < SCHEMA_VERSION) {
    return { ok: false, message: OUTDATED_MESSAGE };
  }
  return {
    ok: true,
    needsFirstAdmin: !s.hasAdmin,
    message: s.hasAdmin
      ? 'Connected. Schola\'s tables are installed and the school has an administrator: sign in to continue.'
      : 'Connected. Schola\'s tables are installed. Next, create the first administrator account.',
  };
}

export const connector: ConnectorModule = {
  kind: 'supabase',
  title: 'Supabase (online, for several people)',
  available: () => true,
  createStore: config => new SupabaseStore(getClient(settingsFrom(config))),
  createAuth: (config, store) => store instanceof SupabaseStore
    ? new SupabaseAuth(store.client, { onAccountChange: () => store.accountChanged() })
    : new SupabaseAuth(getClient(settingsFrom(config))),
  createPublicApi: (config, store) => new SupabasePublicApi(store instanceof SupabaseStore ? store.client : getClient(settingsFrom(config))),
  createMail: (config, store) => new SupabaseMail(store instanceof SupabaseStore ? store.client : getClient(settingsFrom(config))),
  testConnection: testSupabaseConnection,
};
