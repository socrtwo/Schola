import { DomainError, StorageError } from '../domain/errors';
import {
  COLLECTIONS, DEFAULT_SETTINGS, SCHEMA_VERSION,
  type CollectionName, type Db, type Meta, type Settings,
} from '../domain/types';
import { buildDemoDb, emptyDb } from './demo';
import { commitRaw, NS, readRaw, storageWorks } from './kv';
import { hasLegacyData, migrateLegacy } from './migrate';

/**
 * The application database: one typed value (`Db`) kept in localStorage, one
 * key per collection so a change rewrites only what changed.
 *
 *  - Reads come from an in-memory snapshot that is re-checked against storage
 *    before every write and whenever another tab writes.
 *  - Writes go through `mutate()`: copy, change, verify, commit atomically.
 *    A failed commit throws StorageError and leaves stored data untouched.
 */

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

type DbKey = 'meta' | 'settings' | CollectionName;
const DB_KEYS: DbKey[] = ['meta', 'settings', ...COLLECTIONS];
export const storageKey = (k: DbKey): string => `${NS}${k}`;
export const SAFETY_KEY = `${NS}safety-snapshot`;

export type StoreStatus =
  /** Nothing stored yet: ask whether to start with demo data or an empty database. */
  | 'uninitialized'
  | 'ready'
  /** The device will not let the app read or write storage at all. */
  | 'unavailable'
  /** Stored data is from a newer version of Schola than this one. */
  | 'too-new';

export interface LoadIssue {
  key: string;
  message: string;
  /** Where the unreadable text was copied so it is not lost. */
  quarantinedAs?: string;
}

interface State {
  status: StoreStatus;
  db: Db;
  raw: Map<string, string | null>;
  issues: LoadIssue[];
}

let state: State | null = null;
const listeners = new Set<() => void>();

function blankState(status: StoreStatus): State {
  return { status, db: emptyDb('own', APP_VERSION, 0), raw: new Map(), issues: [] };
}

function readAllRaw(): Map<string, string | null> {
  const raw = new Map<string, string | null>();
  for (const k of DB_KEYS) raw.set(storageKey(k), readRaw(storageKey(k)));
  return raw;
}

function sameRaw(a: Map<string, string | null>, b: Map<string, string | null>): boolean {
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return a.size === b.size;
}

/** Keep unreadable stored text instead of silently replacing it with nothing. */
function quarantine(key: string, text: string, issues: LoadIssue[], why: string): void {
  const copyKey = `${NS}quarantine:${key.slice(NS.length)}:${Date.now()}`;
  let stored: string | undefined;
  try {
    commitRaw(new Map([[copyKey, text]]));
    stored = copyKey;
  } catch { /* no room for the copy; the original key is still untouched until the next save */ }
  issues.push({ key, message: why, quarantinedAs: stored });
}

function parseState(raw: Map<string, string | null>): State {
  const issues: LoadIssue[] = [];
  const metaText = raw.get(storageKey('meta'));
  if (metaText == null) return { ...blankState('uninitialized'), raw };

  let meta: Meta;
  try {
    meta = JSON.parse(metaText) as Meta;
    if (!meta || typeof meta !== 'object' || typeof meta.schemaVersion !== 'number') throw new Error('bad meta');
  } catch {
    quarantine(storageKey('meta'), metaText, issues, 'The database header could not be read.');
    meta = { schemaVersion: SCHEMA_VERSION, dataset: 'own', initializedAt: Date.now(), appVersionAtInit: APP_VERSION };
  }
  if (meta.schemaVersion > SCHEMA_VERSION) {
    return { ...blankState('too-new'), raw, issues };
  }

  const db = emptyDb(meta.dataset === 'demo' ? 'demo' : 'own', APP_VERSION, meta.initializedAt);
  db.meta = { ...db.meta, ...meta, schemaVersion: SCHEMA_VERSION };

  const settingsText = raw.get(storageKey('settings'));
  if (settingsText != null) {
    try {
      const s = JSON.parse(settingsText) as Partial<Settings>;
      if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('bad settings');
      db.settings = { ...DEFAULT_SETTINGS, ...s };
    } catch {
      quarantine(storageKey('settings'), settingsText, issues, 'Saved settings could not be read; defaults are in use.');
    }
  }

  for (const name of COLLECTIONS) {
    const text = raw.get(storageKey(name));
    if (text == null) continue;
    try {
      const value: unknown = JSON.parse(text);
      if (!Array.isArray(value)) throw new Error('not a list');
      (db[name] as unknown[]) = value.filter(v => v !== null && typeof v === 'object');
    } catch {
      quarantine(storageKey(name), text, issues,
        `Stored ${name} could not be read. A copy of the unreadable data was kept; restore a backup to recover it.`);
    }
  }
  return { status: 'ready', db, raw, issues };
}

function serialize(db: Db): Map<string, string> {
  const out = new Map<string, string>();
  for (const k of DB_KEYS) out.set(storageKey(k), JSON.stringify(db[k]));
  return out;
}

function notify(): void {
  for (const fn of [...listeners]) fn();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('schola:changed'));
}

/** Tell the UI a save failed, so it can show a banner even if the caller forgets to. */
function announceFailure(err: StorageError): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('schola:storage-error', { detail: err }));
  }
}

function load(): State {
  if (!storageWorks()) return blankState('unavailable');
  let raw: Map<string, string | null>;
  try {
    raw = readAllRaw();
  } catch {
    return blankState('unavailable');
  }
  if (raw.get(storageKey('meta')) == null && hasLegacyData()) {
    // First run of v1.4 on a device that used v1.0–v1.3: convert, keep the old keys.
    try {
      const migrated = migrateLegacy(buildDemoDb(APP_VERSION), APP_VERSION);
      const next = serialize(migrated);
      commitRaw(new Map(next));
      return { status: 'ready', db: migrated, raw: new Map(next), issues: [] };
    } catch (err) {
      const s = blankState('unavailable');
      s.issues.push({ key: 'legacy', message: err instanceof Error ? err.message : 'Upgrade of stored data failed.' });
      return s;
    }
  }
  return parseState(raw);
}

function current(): State {
  if (!state) state = load();
  return state;
}

/** Re-read storage; adopt what another tab or window wrote. */
export function refresh(): void {
  const s = current();
  if (s.status === 'unavailable') { state = load(); if (state.status !== 'unavailable') notify(); return; }
  let raw: Map<string, string | null>;
  try { raw = readAllRaw(); } catch { return; }
  if (sameRaw(raw, s.raw)) return;
  state = parseState(raw);
  notify();
}

export function getStatus(): StoreStatus { return current().status; }
export function getLoadIssues(): LoadIssue[] { return current().issues; }

/** Current snapshot. Treat it as read-only; change data only through `mutate`. */
export function getDb(): Db { return current().db; }

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function clone<T>(value: T): T {
  return typeof structuredClone === 'function'
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value)) as T;
}

function commit(next: Db, prev: State): void {
  const serialized = serialize(next);
  const changes = new Map<string, string | null>();
  for (const [k, v] of serialized) if (prev.raw.get(k) !== v) changes.set(k, v);
  if (changes.size === 0) return;
  // Never overwrite unreadable data that could not be copied aside first.
  const unsafe = prev.issues.find(i => !i.quarantinedAs && changes.has(i.key));
  if (unsafe) {
    const err = new StorageError('write-failed',
      'Some stored data is unreadable and could not be set aside, so changes are blocked to protect it. Restore a backup or free up storage space.',
      unsafe.key);
    announceFailure(err);
    throw err;
  }
  try {
    commitRaw(changes);
  } catch (err) {
    if (err instanceof StorageError) announceFailure(err);
    throw err;
  }
  state = { status: 'ready', db: next, raw: new Map(serialized), issues: prev.issues };
  notify();
}

/**
 * Change the database. `fn` receives a private copy and edits it in place; if
 * `fn` throws nothing is saved. When the device refuses the write a
 * StorageError is thrown and stored data is left exactly as it was.
 *
 * Pass `{ touch: false }` for bookkeeping that should not count as a data
 * change (e.g. recording that a backup was made).
 */
export function mutate<T>(fn: (db: Db) => T, opts: { touch?: boolean } = {}): T {
  refresh();
  const s = current();
  if (s.status !== 'ready') {
    const err = new StorageError('not-ready', 'The database is not available.');
    announceFailure(err);
    throw err;
  }
  const draft = clone(s.db);
  const result = fn(draft);
  if (opts.touch !== false) draft.meta.lastChangeAt = Date.now();
  commit(draft, s);
  return result;
}

/** First-run choice: create the database with demonstration data or empty. */
export function initialize(dataset: 'demo' | 'own'): void {
  const s = current();
  if (s.status === 'ready') throw new DomainError('already-initialized', 'This device already has a Schola database.');
  if (s.status !== 'uninitialized') throw new StorageError('unavailable', 'Storage is not available on this device.');
  const db = dataset === 'demo' ? buildDemoDb(APP_VERSION) : emptyDb('own', APP_VERSION);
  commit(db, s);
}

/**
 * Replace the entire database (restore, "start empty", "load demo").
 * Callers are responsible for taking a safety copy first.
 */
export function replaceDb(next: Db): void {
  refresh();
  const s = current();
  if (s.status === 'unavailable') throw new StorageError('unavailable', 'Storage is not available on this device.');
  if (s.status === 'too-new') {
    throw new DomainError('too-new', 'This device holds data from a newer version of Schola. Update Schola before replacing it.');
  }
  const db = clone(next);
  db.meta = { ...db.meta, schemaVersion: SCHEMA_VERSION, lastChangeAt: Date.now() };
  commit(db, { ...s, issues: [] });
}

/** Discard the in-memory snapshot, read storage again from scratch, and tell every screen. */
export function reloadFromStorage(): void {
  state = load();
  notify();
}

/** Tests only: forget the in-memory snapshot so the next read comes from storage. */
export function resetStoreForTests(): void {
  state = null;
  listeners.clear();
}

if (typeof window !== 'undefined') {
  // Another tab or window (for example the registration page) changed the data.
  window.addEventListener('storage', e => {
    if (e.key === null || e.key.startsWith(NS)) refresh();
  });
}
