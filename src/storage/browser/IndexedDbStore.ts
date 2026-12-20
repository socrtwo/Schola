/**
 * "This browser on this device": the school's data kept in IndexedDB.
 *
 * How writes work. Every change (a single insert/update/remove, or a whole
 * `transaction(work)`) is first collected in memory as a change set while
 * `work` runs: reads inside it see its own pending changes. When `work`
 * finishes, the change set is written in ONE IndexedDB readwrite
 * transaction across every object store it touches. That transaction first
 * re-reads each record the change set was based on and refuses (ConflictError)
 * if another tab changed it in the meantime; then it writes. Either every
 * write lands or none does, so a failure (storage full, browser refused,
 * conflict, an error thrown by `work`) leaves nothing half-saved.
 *
 * Collecting first is deliberate: an IndexedDB transaction closes itself as
 * soon as code awaits anything else, so `work` could not otherwise await
 * ordinary promises safely.
 *
 * Optimistic concurrency, NotFoundError/ConflictError and query semantics
 * are exactly those of MemoryStore (src/core/memoryStore.ts, src/core/query.ts).
 */
import { ConflictError, NotFoundError } from '../../core/errors';
import { newId, nowISO } from '../../core/ids';
import { nextTimestamp } from '../../core/memoryStore';
import type {
  BaseRecord, CollectionName, ID, NewRecord, RecordPatch, RecordTypes,
} from '../../core/model';
import { COLLECTIONS } from '../../core/model';
import { applyQuery } from '../../core/query';
import type {
  BlobStore, Collection, DataStore, Query, StoreCapabilities, StoreHealth, WriteOptions,
} from '../../core/store';
import {
  BLOB_STORE, DEFAULT_DB_NAME, blobToStored, getIndexedDb, openDatabase, storedToBlob, toStorageError,
  type StoredBlob,
} from './idb';

/** Fields the store sets itself; a patch can never change them. */
const FIXED_FIELDS: readonly string[] = ['id', 'createdAt', 'updatedAt', 'version'];
const clone = <T>(v: T): T => (v === undefined || v === null ? v : (JSON.parse(JSON.stringify(v)) as T));

export interface IndexedDbStoreOptions {
  /** Database name. Default 'schola2'; tests use their own names. */
  name?: string;
  /** IndexedDB implementation. Default: the browser's own. */
  factory?: IDBFactory | null;
  /**
   * BroadcastChannel used to tell other tabs about changes. Default 'schola2'
   * for the default database (otherwise 'schola2:<name>'); null = none.
   */
  channelName?: string | null;
  /** Ask the browser to keep the data (navigator.storage.persist) when opening. Default true. */
  requestPersistence?: boolean;
}

/** Whether the browser has promised not to clear Schola's data when space runs low. */
export type Persistence = 'persistent' | 'best-effort' | 'unknown';

// ── Change sets ─────────────────────────────────────────────────────────────

interface RowChange {
  /** The record as it should be stored, or null to delete it. */
  final: BaseRecord | null;
  /**
   * What the stored record must still be when the change is written:
   * a version number, null = must not exist, undefined = no check (putMany, after clear).
   */
  base?: number | null;
}

interface CollectionChange {
  cleared: boolean;
  rows: Map<ID, RowChange>;
}

class ChangeSet {
  readonly collections = new Map<CollectionName, CollectionChange>();
  readonly blobs = new Map<string, StoredBlob | null>();
  finished = false;

  forCollection(name: CollectionName): CollectionChange {
    let c = this.collections.get(name);
    if (!c) {
      c = { cleared: false, rows: new Map() };
      this.collections.set(name, c);
    }
    return c;
  }

  assertOpen(): void {
    if (this.finished) throw new Error('This transaction has already finished; start a new one.');
  }
}

// ── The store ───────────────────────────────────────────────────────────────

let instanceCounter = 0;

export class IndexedDbStore implements DataStore {
  readonly kind = 'browser' as const;
  readonly label = 'This browser on this device';
  readonly capabilities: StoreCapabilities = {
    multiUser: false, enforcesPermissions: false, realtime: false, publicRegistration: false,
    scheduledJobs: false, attachments: true, transactions: true, offline: true,
  };
  readonly blobs: BlobStore;
  readonly dbName: string;

  private readonly factory: IDBFactory | null;
  private readonly channelName: string | null;
  private readonly requestPersistence: boolean;
  private readonly instanceId = `${Date.now().toString(36)}-${++instanceCounter}`;
  private db: IDBDatabase | null = null;
  private opening: Promise<IDBDatabase> | null = null;
  private channel: BroadcastChannel | null = null;
  private listeners = new Map<CollectionName, Set<() => void>>();
  private persistence: Persistence = 'unknown';

  constructor(options: IndexedDbStoreOptions = {}) {
    this.dbName = options.name ?? DEFAULT_DB_NAME;
    this.factory = getIndexedDb(options.factory);
    this.channelName = options.channelName === undefined
      ? (this.dbName === DEFAULT_DB_NAME ? 'schola2' : `schola2:${this.dbName}`)
      : options.channelName;
    this.requestPersistence = options.requestPersistence ?? true;
    this.blobs = new StoreBlobs(this);
  }

  async open(): Promise<void> {
    await this.database();
    this.listenToOtherTabs();
    if (this.requestPersistence) this.askToPersist();
  }

  async close(): Promise<void> {
    if (this.channel) {
      try { this.channel.close(); } catch { /* already closed */ }
      this.channel = null;
    }
    const db = this.db;
    this.db = null;
    db?.close();
  }

  collection<K extends CollectionName>(name: K): Collection<RecordTypes[K]> {
    return new StoreCollection<RecordTypes[K]>(this, name);
  }

  /**
   * Runs `work` and writes everything it changed in one IndexedDB transaction.
   * If `work` throws, or the write fails, nothing is saved.
   */
  async transaction<R>(work: (tx: DataStore) => Promise<R>): Promise<R> {
    return this.run(work, false);
  }

  subscribe(name: CollectionName, listener: () => void): () => void {
    let set = this.listeners.get(name);
    if (!set) {
      set = new Set();
      this.listeners.set(name, set);
    }
    set.add(listener);
    return () => { set!.delete(listener); };
  }

  async health(): Promise<StoreHealth> {
    try {
      await this.database();
    } catch (err) {
      return { ok: false, detail: toStorageError(err, true).message };
    }
    const persistence = await this.currentPersistence();
    const parts = ['Saved in this browser on this device only.'];
    if (persistence === 'persistent') {
      parts.push('The browser has agreed to keep this data until you remove it.');
    } else if (persistence === 'best-effort') {
      parts.push('The browser may clear this data if the device runs low on space, so download a backup regularly.');
    } else {
      parts.push('This browser does not say whether it will keep the data, so download a backup regularly.');
    }
    const usage = await storageEstimate();
    if (usage) parts.push(usage);
    return { ok: true, detail: parts.join(' ') };
  }

  /** Whether the browser promised to keep the data (as far as this browser says). */
  async currentPersistence(): Promise<Persistence> {
    const storage = navigatorStorage();
    if (storage?.persisted) {
      try {
        this.persistence = (await storage.persisted()) ? 'persistent' : 'best-effort';
      } catch { /* keep what we knew */ }
    }
    return this.persistence;
  }

  // ── internals used by the collections and the change sets ────────────────

  /** The open database, opening it on first use. */
  async database(): Promise<IDBDatabase> {
    if (this.db) return this.db;
    if (!this.opening) {
      const factory = this.factory;
      if (!factory) return Promise.reject(toStorageError(new Error('IndexedDB is not available'), true));
      this.opening = openDatabase(factory, this.dbName).then(db => {
        db.onversionchange = () => {
          // A newer Schola in another tab needs to upgrade: step aside; we reopen on next use.
          db.close();
          if (this.db === db) this.db = null;
        };
        db.onclose = () => { if (this.db === db) this.db = null; };
        this.db = db;
        return db;
      });
      this.opening.then(() => { this.opening = null; }, () => { this.opening = null; });
    }
    return this.opening;
  }

  /** Reads with a readonly transaction. */
  async read<R>(storeName: string, op: (os: IDBObjectStore) => IDBRequest): Promise<R> {
    const db = await this.database();
    return new Promise<R>((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = op(tx.objectStore(storeName));
        req.onsuccess = () => resolve(req.result as R);
        req.onerror = () => reject(toStorageError(req.error, true, storeName));
        tx.onabort = () => reject(toStorageError(tx.error, true, storeName));
      } catch (err) {
        reject(toStorageError(err, true, storeName));
      }
    });
  }

  readOne(name: CollectionName, id: ID): Promise<BaseRecord | null> {
    return this.read<BaseRecord | undefined>(name, os => os.get(id)).then(r => r ?? null);
  }

  readAll(name: CollectionName): Promise<BaseRecord[]> {
    return this.read<BaseRecord[]>(name, os => os.getAll());
  }

  countAll(name: CollectionName): Promise<number> {
    return this.read<number>(name, os => os.count());
  }

  readBlob(key: string): Promise<StoredBlob | null> {
    return this.read<StoredBlob | undefined>(BLOB_STORE, os => os.get(key)).then(r => r ?? null);
  }

  async blobKeys(): Promise<string[]> {
    const keys = await this.read<IDBValidKey[]>(BLOB_STORE, os => os.getAllKeys());
    return keys.map(k => String(k));
  }

  /**
   * Runs `work` against a change set and writes the change set. Single
   * operations (`retry`) are run again when another tab changed a record
   * between the read and the write; the operation then re-checks its own
   * expectedVersion, so nothing is overwritten unseen.
   */
  async run<R>(work: (tx: TxView) => Promise<R>, retry: boolean): Promise<R> {
    for (let attempt = 0; ; attempt++) {
      const changes = new ChangeSet();
      let result: R;
      try {
        result = await work(new TxView(this, changes));
      } finally {
        changes.finished = true;
      }
      try {
        const touched = await this.commit(changes);
        this.changed(touched, true);
        return result;
      } catch (err) {
        if (retry && attempt < 3 && err instanceof ConflictError) continue;
        throw err;
      }
    }
  }

  /** Writes a change set in one readwrite transaction (all or nothing). */
  private async commit(changes: ChangeSet): Promise<CollectionName[]> {
    const touched = [...changes.collections.entries()].filter(([, c]) => c.cleared || c.rows.size > 0);
    const storeNames: string[] = touched.map(([n]) => n);
    if (changes.blobs.size) storeNames.push(BLOB_STORE);
    if (!storeNames.length) return [];
    const db = await this.database();

    return new Promise<CollectionName[]>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = db.transaction(storeNames, 'readwrite', { durability: 'strict' });
      } catch (err) {
        reject(toStorageError(err));
        return;
      }
      let failure: Error | null = null;
      const fail = (err: Error) => {
        if (!failure) failure = err;
        try { tx.abort(); } catch { /* already finishing */ }
      };
      tx.oncomplete = () => resolve(touched.map(([n]) => n));
      tx.onabort = () => reject(failure ?? toStorageError(tx.error));
      // A failed request aborts the transaction; onabort reports it.
      tx.onerror = () => {};

      const writeAll = () => {
        try {
          for (const [name, c] of touched) {
            const os = tx.objectStore(name);
            if (c.cleared) os.clear();
            for (const [id, ch] of c.rows) {
              if (ch.final) os.put(ch.final);
              else os.delete(id);
            }
          }
          if (changes.blobs.size) {
            const os = tx.objectStore(BLOB_STORE);
            for (const [key, value] of changes.blobs) {
              if (value) os.put(value, key);
              else os.delete(key);
            }
          }
        } catch (err) {
          fail(toStorageError(err));
        }
      };

      const checks: { name: CollectionName; id: ID; base: number | null }[] = [];
      for (const [name, c] of touched) {
        if (c.cleared) continue;
        for (const [id, ch] of c.rows) if (ch.base !== undefined) checks.push({ name, id, base: ch.base });
      }
      if (!checks.length) {
        writeAll();
        return;
      }
      let pending = checks.length;
      try {
        for (const chk of checks) {
          const req = tx.objectStore(chk.name).get(chk.id);
          req.onsuccess = () => {
            if (failure) return;
            const cur = req.result as BaseRecord | undefined;
            const ok = chk.base === null ? cur === undefined : cur !== undefined && cur.version === chk.base;
            if (!ok) {
              fail(new ConflictError(chk.name, chk.id, chk.base ?? undefined, cur?.version));
              return;
            }
            pending -= 1;
            if (pending === 0) writeAll();
          };
        }
      } catch (err) {
        fail(toStorageError(err));
      }
    });
  }

  /** Tells listeners (and, for our own changes, other tabs) that collections changed. */
  private changed(names: readonly CollectionName[], broadcast: boolean): void {
    for (const name of names) {
      for (const l of [...(this.listeners.get(name) ?? [])]) {
        try { l(); } catch { /* a listener's failure must not break the write */ }
      }
    }
    if (broadcast && names.length && this.channel) {
      try {
        this.channel.postMessage({ type: 'changed', from: this.instanceId, collections: [...names] });
      } catch { /* other tabs will see the change on their next read */ }
    }
  }

  private listenToOtherTabs(): void {
    if (this.channel || !this.channelName || typeof BroadcastChannel === 'undefined') return;
    try {
      const channel = new BroadcastChannel(this.channelName);
      channel.onmessage = (e: MessageEvent) => {
        const data = e.data as { type?: unknown; from?: unknown; collections?: unknown } | null;
        if (!data || data.type !== 'changed' || data.from === this.instanceId || !Array.isArray(data.collections)) return;
        const names = data.collections.filter((n): n is CollectionName => (COLLECTIONS as readonly string[]).includes(n as string));
        this.changed(names, false);
      };
      // Node (tests, Electron main) would otherwise keep running just for this channel.
      (channel as unknown as { unref?: () => void }).unref?.();
      this.channel = channel;
    } catch {
      this.channel = null;
    }
  }

  private askToPersist(): void {
    const storage = navigatorStorage();
    if (!storage?.persist) return;
    // Not awaited: some browsers ask the person first, and opening must not wait for that answer.
    void (async () => {
      try {
        if (storage.persisted && (await storage.persisted())) {
          this.persistence = 'persistent';
          return;
        }
        this.persistence = (await storage.persist()) ? 'persistent' : 'best-effort';
      } catch { /* the browser declined to say */ }
    })();
  }
}

function navigatorStorage(): StorageManager | undefined {
  try {
    return typeof navigator !== 'undefined' ? navigator.storage : undefined;
  } catch {
    return undefined;
  }
}

async function storageEstimate(): Promise<string | null> {
  const storage = navigatorStorage();
  if (!storage?.estimate) return null;
  try {
    const { usage, quota } = await storage.estimate();
    if (typeof usage !== 'number' || typeof quota !== 'number' || quota <= 0) return null;
    return `Using about ${formatMegabytes(usage)} of the ${formatMegabytes(quota)} this browser allows.`;
  } catch {
    return null;
  }
}

function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return mb < 1 ? 'less than 1 MB' : `${Math.round(mb)} MB`;
}

// ── Collections outside a transaction ───────────────────────────────────────

class StoreCollection<T extends BaseRecord> implements Collection<T> {
  constructor(private store: IndexedDbStore, readonly name: CollectionName) {}

  async get(id: ID): Promise<T | null> {
    return (await this.store.readOne(this.name, id)) as T | null;
  }

  async list(query?: Query<T>): Promise<T[]> {
    return applyQuery((await this.store.readAll(this.name)) as T[], query);
  }

  async count(query?: Query<T>): Promise<number> {
    if (!query?.where || !Object.keys(query.where).length) return this.store.countAll(this.name);
    return applyQuery((await this.store.readAll(this.name)) as T[], { where: query.where }).length;
  }

  insert(record: NewRecord<T>): Promise<T> {
    return this.store.run(tx => tx.typed<T>(this.name).insert(record), true);
  }

  update(id: ID, patch: RecordPatch<T>, options?: WriteOptions): Promise<T> {
    return this.store.run(tx => tx.typed<T>(this.name).update(id, patch, options), true);
  }

  remove(id: ID, options?: WriteOptions): Promise<void> {
    return this.store.run(tx => tx.typed<T>(this.name).remove(id, options), true);
  }

  putMany(records: T[]): Promise<void> {
    return this.store.run(tx => tx.typed<T>(this.name).putMany(records), false);
  }

  clear(): Promise<void> {
    return this.store.run(tx => tx.typed<T>(this.name).clear(), false);
  }
}

class StoreBlobs implements BlobStore {
  constructor(private store: IndexedDbStore) {}
  put(key: string, blob: Blob): Promise<void> {
    return this.store.run(tx => tx.blobs.put(key, blob), false);
  }
  async get(key: string): Promise<Blob | null> {
    const stored = await this.store.readBlob(key);
    return stored ? storedToBlob(stored) : null;
  }
  remove(key: string): Promise<void> {
    return this.store.run(tx => tx.blobs.remove(key), false);
  }
  keys(): Promise<string[]> {
    return this.store.blobKeys();
  }
}

// ── The view a transaction's work runs against ──────────────────────────────

class TxView implements DataStore {
  readonly kind: DataStore['kind'];
  readonly label: string;
  readonly capabilities: StoreCapabilities;
  readonly blobs: TxBlobs;

  constructor(private store: IndexedDbStore, private changes: ChangeSet) {
    this.kind = store.kind;
    this.label = store.label;
    this.capabilities = store.capabilities;
    this.blobs = new TxBlobs(store, changes);
  }

  async open(): Promise<void> {}
  async close(): Promise<void> {}

  collection<K extends CollectionName>(name: K): Collection<RecordTypes[K]> {
    return this.typed<RecordTypes[K]>(name);
  }

  /** The same, for code that already knows the record type. */
  typed<T extends BaseRecord>(name: CollectionName): Collection<T> {
    return new TxCollection<T>(this.store, this.changes, name);
  }

  /** A transaction inside a transaction simply joins it. */
  async transaction<R>(work: (tx: DataStore) => Promise<R>): Promise<R> {
    this.changes.assertOpen();
    return work(this);
  }

  subscribe(name: CollectionName, listener: () => void): () => void {
    return this.store.subscribe(name, listener);
  }

  health(): Promise<StoreHealth> {
    return this.store.health();
  }
}

class TxCollection<T extends BaseRecord> implements Collection<T> {
  constructor(private store: IndexedDbStore, private changes: ChangeSet, readonly name: CollectionName) {}

  private get pending(): CollectionChange {
    return this.changes.forCollection(this.name);
  }

  /** The record as this transaction sees it, and what to check when writing it. */
  private async lookup(id: ID): Promise<{ row: T | null; base: number | null | undefined }> {
    this.changes.assertOpen();
    const c = this.pending;
    const ch = c.rows.get(id);
    if (ch) return { row: ch.final as T | null, base: ch.base };
    if (c.cleared) return { row: null, base: undefined };
    const stored = (await this.store.readOne(this.name, id)) as T | null;
    return { row: stored, base: stored ? stored.version : null };
  }

  private async visibleRows(): Promise<T[]> {
    this.changes.assertOpen();
    const c = this.pending;
    const base = c.cleared ? [] : ((await this.store.readAll(this.name)) as T[]);
    if (!c.rows.size) return base;
    const byId = new Map(base.map(r => [r.id, r]));
    for (const [id, ch] of c.rows) {
      if (ch.final) byId.set(id, ch.final as T);
      else byId.delete(id);
    }
    return [...byId.values()];
  }

  async get(id: ID): Promise<T | null> {
    return clone((await this.lookup(id)).row);
  }

  async list(query?: Query<T>): Promise<T[]> {
    return applyQuery(await this.visibleRows(), query).map(clone);
  }

  async count(query?: Query<T>): Promise<number> {
    return applyQuery(await this.visibleRows(), { where: query?.where }).length;
  }

  async insert(record: NewRecord<T>): Promise<T> {
    const id = record.id ?? newId();
    const { row, base } = await this.lookup(id);
    if (row) throw new ConflictError(this.name, id);
    const now = nowISO();
    const next = { ...clone(record), id, createdAt: now, updatedAt: now, version: 1 } as unknown as T;
    this.pending.rows.set(id, { final: next, base });
    return clone(next);
  }

  async update(id: ID, patch: RecordPatch<T>, options: WriteOptions = {}): Promise<T> {
    const { row, base } = await this.lookup(id);
    if (!row) throw new NotFoundError(this.name, id);
    if (options.expectedVersion !== undefined && options.expectedVersion !== row.version) {
      throw new ConflictError(this.name, id, options.expectedVersion, row.version);
    }
    const p = clone(patch) as Record<string, unknown>;
    for (const k of FIXED_FIELDS) delete p[k];
    const next: Record<string, unknown> = {
      ...(row as unknown as Record<string, unknown>), ...p,
      id, createdAt: row.createdAt, updatedAt: nextTimestamp(row.updatedAt), version: row.version + 1,
    };
    // A key given with the value undefined removes that field (clearing an optional field).
    // Delete it explicitly rather than relying on how the record is copied.
    for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
      if (v === undefined && !FIXED_FIELDS.includes(k)) delete next[k];
    }
    this.pending.rows.set(id, { final: clone(next) as unknown as T, base });
    return clone(next) as unknown as T;
  }

  async remove(id: ID, options: WriteOptions = {}): Promise<void> {
    const { row, base } = await this.lookup(id);
    if (!row) throw new NotFoundError(this.name, id);
    if (options.expectedVersion !== undefined && options.expectedVersion !== row.version) {
      throw new ConflictError(this.name, id, options.expectedVersion, row.version);
    }
    this.pending.rows.set(id, { final: null, base });
  }

  async putMany(records: T[]): Promise<void> {
    this.changes.assertOpen();
    const rows = this.pending.rows;
    for (const r of records) {
      rows.set(r.id, { final: clone(r), base: rows.get(r.id)?.base });
    }
  }

  async clear(): Promise<void> {
    this.changes.assertOpen();
    const c = this.pending;
    c.cleared = true;
    c.rows = new Map();
  }
}

class TxBlobs implements BlobStore {
  constructor(private store: IndexedDbStore, private changes: ChangeSet) {}

  async put(key: string, blob: Blob): Promise<void> {
    this.changes.assertOpen();
    const stored = await blobToStored(blob);
    this.changes.blobs.set(key, stored);
  }

  async get(key: string): Promise<Blob | null> {
    this.changes.assertOpen();
    if (this.changes.blobs.has(key)) {
      const v = this.changes.blobs.get(key);
      return v ? storedToBlob(v) : null;
    }
    const stored = await this.store.readBlob(key);
    return stored ? storedToBlob(stored) : null;
  }

  async remove(key: string): Promise<void> {
    this.changes.assertOpen();
    this.changes.blobs.set(key, null);
  }

  async keys(): Promise<string[]> {
    this.changes.assertOpen();
    const all = new Set(await this.store.blobKeys());
    for (const [key, v] of this.changes.blobs) {
      if (v) all.add(key);
      else all.delete(key);
    }
    return [...all];
  }
}
