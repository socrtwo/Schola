/**
 * The storage contract. Every storage mode implements DataStore; screens and
 * domain code only ever talk to this interface, never to a database directly.
 * tests/conformance/dataStore.ts is the executable version of this contract:
 * every connector must pass it.
 */
import type {
  BaseRecord, CollectionName, ID, NewRecord, RecordPatch, RecordTypes,
} from './model';

export type StorageKind =
  | 'memory' | 'browser' | 'sqlite-file' | 'supabase' | 'google-sheets' | 'mysql' | 'postgres' | 'access';

export interface StoreCapabilities {
  /** Several people can use the same data at once from different devices. */
  multiUser: boolean;
  /** A server checks permissions; if false, roles only hide buttons. */
  enforcesPermissions: boolean;
  /** Changes made elsewhere arrive without reloading. */
  realtime: boolean;
  /** The public can register online from their own devices. */
  publicRegistration: boolean;
  /** Something runs on a schedule without the app open (e.g. the Sunday email). */
  scheduledJobs: boolean;
  /** Files (pictures, materials) can be stored. */
  attachments: boolean;
  transactions: boolean;
  /** Works without an internet connection. */
  offline: boolean;
}

// ── Queries ─────────────────────────────────────────────────────────────────
// Deliberately small, so that every backend (SQL, PostgREST, IndexedDB, Google
// Sheets) can run it. Anything fancier is done in code after list().

export type Condition<V> = V | { in: V[] } | { ne: V } | { gte?: V; lte?: V };
export type Where<T> = { [K in keyof T]?: Condition<T[K]> };

export interface OrderBy<T> {
  field: keyof T & string;
  dir?: 'asc' | 'desc';
}

export interface Query<T> {
  where?: Where<T>;
  orderBy?: OrderBy<T>[];
  limit?: number;
  offset?: number;
}

export interface WriteOptions {
  /** Refuse the write (ConflictError) unless the stored record has this version. */
  expectedVersion?: number;
}

export interface Collection<T extends BaseRecord> {
  readonly name: CollectionName;
  get(id: ID): Promise<T | null>;
  list(query?: Query<T>): Promise<T[]>;
  count(query?: Query<T>): Promise<number>;
  /** Creates a record; fills id (if missing), createdAt, updatedAt, version = 1. */
  insert(record: NewRecord<T>): Promise<T>;
  /** Changes fields; bumps version and updatedAt. NotFoundError / ConflictError. */
  update(id: ID, patch: RecordPatch<T>, options?: WriteOptions): Promise<T>;
  /** NotFoundError if missing; ConflictError on version mismatch. */
  remove(id: ID, options?: WriteOptions): Promise<void>;
  /**
   * Writes records exactly as given (keeping id, createdAt, updatedAt, version),
   * replacing any record with the same id. Used by restore and storage switching.
   */
  putMany(records: T[]): Promise<void>;
  /** Removes every record in this collection. Used by restore only. */
  clear(): Promise<void>;
}

export interface BlobStore {
  put(key: string, blob: Blob): Promise<void>;
  get(key: string): Promise<Blob | null>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface StoreHealth {
  ok: boolean;
  detail?: string;
}

export interface DataStore {
  readonly kind: StorageKind;
  /** Plain-language description, e.g. "This browser on this device". */
  readonly label: string;
  readonly capabilities: StoreCapabilities;
  open(): Promise<void>;
  close(): Promise<void>;
  collection<K extends CollectionName>(name: K): Collection<RecordTypes[K]>;
  /** Present only when capabilities.transactions. */
  transaction?<R>(work: (tx: DataStore) => Promise<R>): Promise<R>;
  /** Called after any change to the collection (from this app, another tab, or the server). */
  subscribe(name: CollectionName, listener: () => void): () => void;
  /** Present only when capabilities.attachments. */
  readonly blobs?: BlobStore;
  health(): Promise<StoreHealth>;
}

/** Saved choice of storage mode. Never holds passwords or secret keys. */
export interface StorageConfig {
  kind: StorageKind;
  /** Supabase: project URL and the public (anon) key, which is safe to store. */
  supabase?: { url: string; anonKey: string };
  /** Desktop SQL connectors: connection details without the password. */
  sql?: { host?: string; port?: number; database?: string; user?: string; file?: string; ssl?: boolean };
  /** Google Sheets: spreadsheet id and Apps Script web app URL. */
  sheets?: { spreadsheetId: string; scriptUrl?: string };
  /** 'site': nobody chose this on the device; it came with the school's website and follows it. */
  source?: 'site';
  /** When this mode was chosen. */
  chosenAt: string;
}
