/**
 * In-memory DataStore: the reference implementation of the storage contract.
 * Used by tests, by the setup wizard's preview, and as the model the other
 * connectors are checked against (tests/conformance/dataStore.ts).
 */
import { ConflictError, NotFoundError } from './errors';
import { newId, nowISO } from './ids';
import type {
  BaseRecord, CollectionName, ID, NewRecord, RecordPatch, RecordTypes,
} from './model';
import { applyQuery } from './query';
import type {
  BlobStore, Collection, DataStore, Query, StoreCapabilities, StoreHealth, WriteOptions,
} from './store';

const PROTECTED_KEYS = new Set(['id', 'createdAt', 'updatedAt', 'version']);

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

/** Strictly later than `prev`, even if the clock has not moved. */
export function nextTimestamp(prev?: string): string {
  const now = nowISO();
  if (!prev || now > prev) return now;
  return new Date(Date.parse(prev) + 1).toISOString();
}

class MemoryCollection<T extends BaseRecord> implements Collection<T> {
  private rows = new Map<ID, T>();
  constructor(readonly name: CollectionName, private notify: (name: CollectionName) => void) {}

  async get(id: ID): Promise<T | null> {
    const r = this.rows.get(id);
    return r ? clone(r) : null;
  }

  async list(query?: Query<T>): Promise<T[]> {
    return applyQuery([...this.rows.values()], query).map(clone);
  }

  async count(query?: Query<T>): Promise<number> {
    return applyQuery([...this.rows.values()], { where: query?.where }).length;
  }

  async insert(record: NewRecord<T>): Promise<T> {
    const id = record.id ?? newId();
    if (this.rows.has(id)) throw new ConflictError(this.name, id);
    const now = nowISO();
    const row = { ...clone(record), id, createdAt: now, updatedAt: now, version: 1 } as unknown as T;
    this.rows.set(id, row);
    this.notify(this.name);
    return clone(row);
  }

  async update(id: ID, patch: RecordPatch<T>, options: WriteOptions = {}): Promise<T> {
    const cur = this.rows.get(id);
    if (!cur) throw new NotFoundError(this.name, id);
    if (options.expectedVersion !== undefined && options.expectedVersion !== cur.version) {
      throw new ConflictError(this.name, id, options.expectedVersion, cur.version);
    }
    const p = clone(patch) as Record<string, unknown>;
    for (const k of ['id', 'createdAt', 'updatedAt', 'version']) delete p[k];
    const next = {
      ...cur, ...p, id, createdAt: cur.createdAt, updatedAt: nextTimestamp(cur.updatedAt), version: cur.version + 1,
    } as T;
    // A key given as undefined removes the field (how an optional field is cleared).
    for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
      if (v === undefined && !PROTECTED_KEYS.has(k)) delete (next as Record<string, unknown>)[k];
    }
    this.rows.set(id, next);
    this.notify(this.name);
    return clone(next);
  }

  async remove(id: ID, options: WriteOptions = {}): Promise<void> {
    const cur = this.rows.get(id);
    if (!cur) throw new NotFoundError(this.name, id);
    if (options.expectedVersion !== undefined && options.expectedVersion !== cur.version) {
      throw new ConflictError(this.name, id, options.expectedVersion, cur.version);
    }
    this.rows.delete(id);
    this.notify(this.name);
  }

  async putMany(records: T[]): Promise<void> {
    for (const r of records) this.rows.set(r.id, clone(r));
    if (records.length) this.notify(this.name);
  }

  async clear(): Promise<void> {
    const had = this.rows.size > 0;
    this.rows.clear();
    if (had) this.notify(this.name);
  }
}

class MemoryBlobs implements BlobStore {
  private blobs = new Map<string, Blob>();
  async put(key: string, blob: Blob): Promise<void> { this.blobs.set(key, blob); }
  async get(key: string): Promise<Blob | null> { return this.blobs.get(key) ?? null; }
  async remove(key: string): Promise<void> { this.blobs.delete(key); }
  async keys(): Promise<string[]> { return [...this.blobs.keys()]; }
}

export class MemoryStore implements DataStore {
  readonly kind = 'memory' as const;
  readonly label = 'Temporary memory (not saved)';
  readonly capabilities: StoreCapabilities = {
    multiUser: false, enforcesPermissions: false, realtime: false, publicRegistration: false,
    scheduledJobs: false, attachments: true, transactions: false, offline: true,
  };
  readonly blobs: BlobStore = new MemoryBlobs();
  private collections = new Map<CollectionName, MemoryCollection<BaseRecord>>();
  private listeners = new Map<CollectionName, Set<() => void>>();

  async open(): Promise<void> {}
  async close(): Promise<void> {}

  collection<K extends CollectionName>(name: K): Collection<RecordTypes[K]> {
    let c = this.collections.get(name);
    if (!c) {
      c = new MemoryCollection<BaseRecord>(name, n => this.emit(n));
      this.collections.set(name, c);
    }
    return c as unknown as Collection<RecordTypes[K]>;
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
    return { ok: true, detail: 'In memory only; everything is lost when the app closes.' };
  }

  private emit(name: CollectionName): void {
    for (const l of this.listeners.get(name) ?? []) {
      try { l(); } catch { /* a listener's failure must not break the write */ }
    }
  }
}
