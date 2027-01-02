/**
 * Opens the school's data when Schola starts:
 *   saved storage choice (or the school this website belongs to; default: this
 *   browser) → connector → store.open() → sign-in provider → public
 *   registration API.
 *
 * It never pretends data is kept:
 *  - if this browser cannot store data (private browsing, IndexedDB blocked
 *    or missing, or browser storage not available in this build), Schola runs
 *    in temporary memory and the shell shows "Nothing you enter will be kept";
 *  - if a saved online database (e.g. Supabase) cannot be opened, the start-up
 *    screen explains why and offers Retry, or this device's browser storage
 *    for now. The saved choice is never changed or deleted here.
 *
 * On a school's own website (schola-connection.json, see siteConnection.ts) a
 * device on which nobody chose anything opens that school. A browser that
 * holds records of its own keeps showing them, and the shell offers the school.
 */
import type { AuthProvider } from '../core/auth';
import { describeError, StorageError } from '../core/errors';
import { nowISO } from '../core/ids';
import type { MailService } from '../core/mail/types';
import type { PublicRegistrationApi } from '../core/publicRegistration';
import type { DataStore, StorageConfig, StorageKind } from '../core/store';
import { keepStorageConfig, loadConnector, loadStorageConfig, saveStorageConfig, type ConnectorModule } from '../storage/registry';
import { loadSiteConnection, type SiteConnection } from '../storage/siteConnection';

/** Why the shell must warn about where data is (or is not) kept. */
export type StorageNotice =
  | {
      kind: 'not-kept';
      /** chosen = "Try it out" mode; the others = this browser could not store data. */
      reason: 'chosen' | 'no-indexeddb' | 'browser-unavailable' | 'browser-failed';
      detail?: string;
    }
  | {
      /** A demonstration with a made-up school (…/?demo), kept in memory. */
      kind: 'demo';
    }
  | {
      /** The saved online storage could not be opened; this device's browser storage is used for now. */
      kind: 'fallback-browser';
      from: StorageKind;
      fromTitle: string;
    }
  | {
      /** This website belongs to a school that is online, but this browser holds records of its own and shows those. */
      kind: 'site-online';
      site: StorageConfig;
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
  /** Sends the school's emails, where a server does that. */
  mail: MailService | null;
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
  /** Open the demonstration, whatever this device is connected to. */
  demo?: boolean;
  /** Seams for tests. */
  loadConfig?: () => StorageConfig | null;
  loadConnector?: (kind: StorageKind) => Promise<ConnectorModule>;
  hasIndexedDB?: () => boolean;
  loadSite?: () => Promise<SiteConnection>;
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
    mail: null,
    info: { config, activeKind: 'memory', title: KIND_TITLES.memory, notice },
  };
}

/** "…/?demo": a link that shows anybody a made-up school, without touching what this device is connected to. */
export function isDemoAddress(search: string = globalThis.location?.search ?? ''): boolean {
  return new URLSearchParams(search).has('demo');
}

async function runDemo(load: (k: StorageKind) => Promise<ConnectorModule>): Promise<BootReady> {
  keepStorageConfig();
  const ready = await runMemory({ kind: 'memory', chosenAt: nowISO() }, { kind: 'demo' }, load);
  const { fillDemo } = await import('./demoSchool');
  await fillDemo(ready.store);
  return { ...ready, info: { ...ready.info, title: 'Demonstration' } };
}

/** Whether this browser already holds a school of its own (set up, or with offerings or people). */
async function browserHoldsRecords(load: (k: StorageKind) => Promise<ConnectorModule>): Promise<boolean> {
  let store: DataStore | null = null;
  try {
    const connector = await load('browser');
    if (!connector.available()) return false;
    store = connector.createStore({ kind: 'browser', chosenAt: nowISO() });
    await store.open();
    for (const name of ['settings', 'offerings', 'people'] as const) {
      if (await store.collection(name).count() > 0) return true;
    }
    return false;
  } catch {
    return false; // nothing that could be shown here
  } finally {
    try { await store?.close(); } catch { /* already unusable */ }
  }
}

type Start = { config: StorageConfig; notice: StorageNotice | null } | { problem: string };

/** What to open: this device's own choice, else the school this website belongs to, else this browser. */
async function chooseStart(
  saved: StorageConfig | null, opts: BootOptions, load: (k: StorageKind) => Promise<ConnectorModule>, hasIDB: () => boolean,
): Promise<Start> {
  if (saved && saved.source !== 'site') return { config: saved, notice: null };
  const browser: StorageConfig = { kind: 'browser', chosenAt: nowISO() };
  const site = await (opts.loadSite ?? loadSiteConnection)();
  if (site.state === 'invalid') return { problem: site.message };
  if (site.state === 'none') return { config: browser, notice: null };
  // Not readable just now: the school this device opened here before, if any.
  if (site.state === 'unknown') return { config: saved ?? browser, notice: null };
  if (saved?.supabase?.url === site.supabase.url && saved.supabase.anonKey === site.supabase.anonKey) return { config: saved, notice: null };
  const config: StorageConfig = { kind: 'supabase', supabase: site.supabase, source: 'site', chosenAt: nowISO() };
  if (!saved && hasIDB() && await browserHoldsRecords(load)) return { config: browser, notice: { kind: 'site-online', site: config } };
  saveStorageConfig(config); // remembered for when the file cannot be read; if this device keeps nothing, it is read again next time
  return { config, notice: null };
}

export async function bootstrap(opts: BootOptions = {}): Promise<BootResult> {
  const load = opts.loadConnector ?? loadConnector;
  const hasIDB = opts.hasIndexedDB ?? defaultHasIndexedDB;
  if (opts.demo ?? (!opts.override && isDemoAddress())) return runDemo(load);
  const start: Start = opts.override
    ? { config: opts.override, notice: null }
    : await chooseStart((opts.loadConfig ?? loadStorageConfig)(), opts, load, hasIDB);
  if ('problem' in start) {
    return {
      status: 'failed',
      config: { kind: 'supabase', source: 'site', chosenAt: nowISO() },
      title: KIND_TITLES.supabase,
      message: "This website's connection to the school's records is not set up correctly. Whoever publishes the website " +
        'needs to correct it. Nothing has been lost.',
      details: start.problem,
    };
  }
  const config = start.config;
  const fallback: StorageNotice | null = opts.fallbackFrom
    ? { kind: 'fallback-browser', from: opts.fallbackFrom.kind, fromTitle: opts.fallbackFrom.title }
    : start.notice;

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
        mail: null,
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
      mail: connector.createMail?.(config, store) ?? null,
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
