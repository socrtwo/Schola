/**
 * The school a published copy of Schola belongs to.
 *
 * A device normally learns where the records are when somebody runs the setup
 * wizard on it. Visitors of the school's website never do that, so a website
 * that belongs to a school carries a small file next to index.html,
 * `schola-connection.json`:
 *
 *   { "supabase": { "url": "https://….supabase.co", "publicKey": "…" } }
 *
 * The file is `{}` in every build; whoever publishes the website fills it in
 * (docs/SUPABASE-SETUP.md, Part 7b; scripts/site-connection.mjs does it on
 * GitHub Pages). Everybody can read it, so only the public key may be there:
 * a secret key is refused here too. Desktop and phone apps do not use it.
 */
import type { StorageConfig } from '../core/store';
import { checkSettings } from './supabase/settings';

export const SITE_CONNECTION_FILE = 'schola-connection.json';

export type SiteConnection =
  /** This website belongs to a school that is kept online. */
  | { state: 'connected'; supabase: NonNullable<StorageConfig['supabase']> }
  /** This copy of Schola belongs to no school in particular. */
  | { state: 'none' }
  /** The file could not be read just now (for example no internet connection). */
  | { state: 'unknown' }
  /** The file is there but cannot be used; `message` says why, in plain words. */
  | { state: 'invalid'; message: string };

/** What the file says. Text that is not JSON counts as "no file" (some web servers answer with a page instead of "not found"). */
export function parseSiteConnection(text: string): SiteConnection {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return /^\s*(<|$)/.test(text) ? { state: 'none' } : { state: 'invalid', message: `The file ${SITE_CONNECTION_FILE} is not written correctly.` };
  }
  const s = (data as { supabase?: { url?: unknown; publicKey?: unknown } } | null)?.supabase;
  if (!s) return { state: 'none' };
  const check = checkSettings({ url: String(s.url ?? ''), anonKey: String(s.publicKey ?? '') });
  if (!check.ok) return { state: 'invalid', message: check.message };
  return { state: 'connected', supabase: { url: check.url, anonKey: check.anonKey } };
}

export async function loadSiteConnection(opts: {
  fetch?: typeof fetch; location?: Pick<Location, 'protocol' | 'href'>; timeoutMs?: number;
} = {}): Promise<SiteConnection> {
  const loc = opts.location ?? globalThis.location;
  const get = opts.fetch ?? globalThis.fetch;
  if (!loc || !/^https?:$/.test(loc.protocol) || typeof get !== 'function') return { state: 'none' };
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), opts.timeoutMs ?? 8000);
  try {
    // Asked again at every start, so that a change reaches everybody.
    const res = await get(new URL(SITE_CONNECTION_FILE, loc.href.split('#')[0]).href, { cache: 'no-cache', signal: abort.signal });
    if (res.status === 404) return { state: 'none' };
    if (!res.ok) return { state: 'unknown' };
    return parseSiteConnection(await res.text());
  } catch {
    return { state: 'unknown' };
  } finally {
    clearTimeout(timer);
  }
}
