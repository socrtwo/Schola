/**
 * Opens the school's data when Schola starts:
 *   saved storage choice (default: this browser) → connector → store.open()
 *   → sign-in provider → public registration API.
 *
 * It never pretends data is kept:
 *  - if this browser cannot store data (private browsing, IndexedDB blocked
 *    or missing, or browser storage not available in this build), Schola runs
 *    in temporary memory and the shell shows "Nothing you enter will be kept";
 *  - if a saved online database (e.g. Supabase) cannot be opened, the start-up
 *    screen explains why and offers Retry, or this device's browser storage
 *    for now. The saved choice is never changed or deleted here.
 */
import type { AuthProvider } from '../core/auth';
import { describeError, StorageError } from '../core/errors';
import { nowISO } from '../core/ids';
import type { PublicRegistrationApi } from '../core/publicRegistration';
import type { DataStore, StorageConfig, StorageKind } from '../core/store';
import { loadConnector, loadStorageConfig, type ConnectorModule } from '../storage/registry';

/** Why the shell must warn about where data is (or is not) kept. */
export type StorageNotice =
  | {
      kind: 'not-kept';
      /** chosen = "Try it out" mode; the others = this browser could not store data. */
      reason: 'chosen' | 'no-indexeddb' | 'browser-unavailable' | 'browser-failed';
      detail?: string;
    }
  | {
      /** The saved online storage could not be opened; this device's browser storage is used for now. */
      kind: 'fallback-browser';
      from: StorageKind;
      fromTitle: string;
    };

export interface BootInfo {
  /** The saved storage choice (or the default when none was saved). */
  config: StorageConfig;
  /** The storage mode actually running. */
  activeKind: StorageKind;
  /** Plain-language name of the running mode. */
  title: string;
  notice: StorageNotice | null;
}

export interface BootReady {
  status: 'ready';
  store: DataStore;
  auth: AuthProvider;
  publicApi: PublicRegistrationApi | null;
  info: BootInfo;
}

export interface BootFailed {
  status: 'failed';
  config: StorageConfig;
  /** Plain-language name of the mode that failed. */
  title: string;
  /** What went wrong, in plain words, and what can be done. */
  message: string;
  /** Technical details for whoever helps. Never contains keys or passwords. */
  details: string;
}

export type BootResult = BootReady | BootFailed;

export interface BootOptions {
  /** Run with this choice instead of the saved one, for this session only (nothing is saved). */
  override?: StorageConfig;
  /** With override: the saved mode that could not be opened (for the banner). */
  fallbackFrom?: { kind: StorageKind; title: string };
  /** Seams for tests. */
  loadConfig?: () => StorageConfig | null;
  loadConnector?: (kind: StorageKind) => Promise<ConnectorModule>;
  hasIndexedDB?: () => boolean;
  /** How long an online store may take to open. Default 30 seconds. */
  openTimeoutMs?: number;
}

const LOCAL_KINDS: readonly StorageKind[] = ['memory', 'browser', 'sqlite-file', 'access'];

export const KIND_TITLES: Record<StorageKind, string> = {
  memory: 'Try it out (nothing is kept)',
  browser: 'This browser on this device',
  'sqlite-file': 'A Schola database file',
  supabase: 'Supabase (online)',
  'google-sheets': 'Google Sheets',
  mysql: 'MySQL or MariaDB server',
  postgres: 'PostgreSQL server',
  access: 'Microsoft Access file',
};

function defaultHasIndexedDB(): boolean {
  try {
    return typeof globalThis.indexedDB !== 'undefined' && globalThis.indexedDB !== null;
  } catch {
    return false;
  }
}

function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  if (!(ms > 0)) return work;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what} did not answer within ${Math.round(ms / 1000)} seconds.`)), ms);
    work.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
  });
}

function technical(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  try { return JSON.stringify(err); } catch { return String(err); }
}

function failureMessage(kind: StorageKind, title: string): string {
  if (kind === 'supabase') {
    return "Schola could not reach your school's online database (Supabase). This usually means this device " +
      'has no internet connection right now, or the Supabase project has been paused (free projects pause ' +
      'after about a week without use; the owner can restore it from the Supabase dashboard). Nothing has been lost.';
  }
  if (LOCAL_KINDS.includes(kind)) {
    return `Schola could not open the school's data (${title}) on this device. Nothing has been changed or deleted.`;
  }
  return `Schola could not reach the school's data (${title}). Check this device's internet or network ` +
    'connection, or ask whoever looks after that database. Nothing has been lost.';
}

async function runMemory(
  config: StorageConfig, notice: StorageNotice, load: (k: StorageKind) => Promise<ConnectorModule>,
): Promise<BootReady> {
  const connector = await load('memory');
  const memConfig: StorageConfig = { kind: 'memory', chosenAt: config.chosenAt };
  const store = connector.createStore(memConfig);
  await store.open();
  return {
    status: 'ready',
    store,
    auth: connector.createAuth(memConfig, store),
    publicApi: connector.createPublicApi(memConfig, store),
    info: { config, activeKind: 'memory', title: KIND_TITLES.memory, notice },
  };
}

export async function bootstrap(opts: BootOptions = {}): Promise<BootResult> {
  const load = opts.loadConnector ?? loadConnector;
  const hasIDB = opts.hasIndexedDB ?? defaultHasIndexedDB;
  const config: StorageConfig = opts.override ?? (opts.loadConfig ?? loadStorageConfig)() ?? { kind: 'browser', chosenAt: nowISO() };
  const fallback: StorageNotice | null = opts.fallbackFrom
    ? { kind: 'fallback-browser', from: opts.fallbackFrom.kind, fromTitle: opts.fallbackFrom.title }
    : null;

  if (config.kind === 'memory') return runMemory(config, { kind: 'not-kept', reason: 'chosen' }, load);

  if (config.kind === 'browser') {
    if (!hasIDB()) return runMemory(config, { kind: 'not-kept', reason: 'no-indexeddb' }, load);
    let connector: ConnectorModule;
    try {
      connector = await load('browser');
    } catch (err) {
      return runMemory(config, { kind: 'not-kept', reason: 'browser-failed', detail: technical(err) }, load);
    }
    if (!connector.available()) return runMemory(config, { kind: 'not-kept', reason: 'browser-unavailable' }, load);
    let store: DataStore | null = null;
    try {
      store = connector.createStore(config);
      await store.open();
      return {
        status: 'ready',
        store,
        auth: connector.createAuth(config, store),
        publicApi: connector.createPublicApi(config, store),
        info: { config, activeKind: 'browser', title: connector.title || KIND_TITLES.browser, notice: fallback },
      };
    } catch (err) {
      try { await store?.close(); } catch { /* already unusable */ }
      // "unavailable" = the browser blocks storage (private window, site data blocked).
      const blocked = err instanceof StorageError && err.code === 'unavailable';
      return runMemory(config, blocked
        ? { kind: 'not-kept', reason: 'no-indexeddb', detail: technical(err) }
        : { kind: 'not-kept', reason: 'browser-failed', detail: technical(err) }, load);
    }
  }

  // Online databases and files: if they cannot be opened, say so plainly.
  let title = KIND_TITLES[config.kind] ?? config.kind;
  let store: DataStore | null = null;
  try {
    const connector = await load(config.kind);
    title = connector.title || title;
    if (!connector.available()) {
      throw new Error(`The ${title} storage mode cannot run in this version or on this device.`);
    }
    store = connector.createStore(config);
    await withTimeout(store.open(), LOCAL_KINDS.includes(config.kind) ? 0 : opts.openTimeoutMs ?? 30_000, title);
    return {
      status: 'ready',
      store,
      auth: connector.createAuth(config, store),
      publicApi: connector.createPublicApi(config, store),
      info: { config, activeKind: config.kind, title, notice: null },
    };
  } catch (err) {
    try { await store?.close(); } catch { /* already unusable */ }
    const where = config.supabase?.url ? `\nProject address: ${config.supabase.url}` : '';
    return {
      status: 'failed',
      config,
      title,
      message: failureMessage(config.kind, title),
      details: `${describeError(err)}\n${technical(err)}${where}`,
    };
  }
}
