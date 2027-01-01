/**
 * SupabaseStore: Schola's DataStore over a Supabase project (PostgreSQL with
 * row-level security, reached through PostgREST by supabase-js).
 *
 * - Every request runs as the signed-in person; the database decides what
 *   they may read and change (supabase/migrations/*_security.sql).
 * - Version numbers and timestamps are set by the database, as MemoryStore
 *   sets them (supabase/migrations/*_schema.sql and *_security.sql).
 * - putMany() and clear() (restore, switching storage) send the header
 *   x-schola-put-many, which the database accepts from administrators only.
 * - Changes made elsewhere arrive through Supabase Realtime; if Realtime is
 *   not available, the store checks for changes every so often instead.
 * - Files are kept in the private Storage bucket "attachments".
 */
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { ConflictError, NotFoundError, PermissionError, StorageError, ValidationError } from '../../core/errors';
import { newId } from '../../core/ids';
import type { BaseRecord, CollectionName, ID, NewRecord, RecordPatch, RecordTypes } from '../../core/model';
import { applyQuery } from '../../core/query';
import type {
  BlobStore, Collection, DataStore, Query, StoreCapabilities, StoreHealth, WriteOptions,
} from '../../core/store';
import { OUTDATED_MESSAGE, SCHEMA_VERSION } from './schemaVersion';
import { ERROR_KEY, NOT_INSTALLED_MESSAGE, fromThrown, toScholaError, type ErrorContext, type SupabaseErrorLike } from './errors';
import { TABLE_SPECS, selectList, type TableSpec } from './fields';
import { patchToRow, recordToRow, rowToRecord, validId, type Row } from './mapping';
import { combinedFilter, overrideFilter, planQuery } from './query';

/** Rows per request when reading (Supabase returns at most 1000 rows per request by default). */
export const PAGE_SIZE = 1000;
/** Records per request when writing many at once. */
export const WRITE_CHUNK = 500;
/** The header that marks a restore / storage switch (see schola_raw_write() in the schema migration). */
export const RAW_WRITE_HEADER = 'x-schola-put-many';
export const ATTACHMENTS_BUCKET = 'attachments';

interface Result<D> {
  data: D | null;
  error: SupabaseErrorLike | null;
  status: number;
  count?: number | null;
}

export interface SupabaseStoreOptions {
  /** Plain-language name shown in Settings. */
  label?: string;
  /** Listen for changes made elsewhere through Supabase Realtime (default true). */
  realtime?: boolean;
  /** How often to look for changes when Realtime is not working, in ms (default 30 s; 0 = never). */
  pollIntervalMs?: number;
  /**
   * For Schola's functions inside Supabase, which use the project's secret key and are nobody's sign-in:
   * read the tables, not the views that show each person what their roles allow.
   */
  server?: boolean;
}

async function run<D>(request: PromiseLike<Result<D>>, ctx: ErrorContext): Promise<Result<D>> {
  let res: Result<D>;
  try {
    res = await request;
  } catch (err) {
    throw fromThrown(err, ctx);
  }
  if (res.error) throw toScholaError(res.error, res.status, ctx);
  return res;
}

class SupabaseCollection<T extends BaseRecord> implements Collection<T> {
  private readonly spec: TableSpec;
  private readonly cols: string;

  constructor(readonly name: CollectionName, private readonly store: SupabaseStore) {
    this.spec = store.server ? { ...TABLE_SPECS[name], readFrom: TABLE_SPECS[name].table } : TABLE_SPECS[name];
    this.cols = selectList(this.spec);
  }

  private get db(): SupabaseClient {
    return this.store.client;
  }

  private toRecord(row: Row): T {
    return rowToRecord<T>(this.spec, row);
  }

  async get(id: ID): Promise<T | null> {
    if (!validId(this.spec, id)) return null;
    const res = await run<Row>(
      this.db.from(this.spec.readFrom).select(this.cols).eq('id', id).maybeSingle() as unknown as PromiseLike<Result<Row>>,
      { collection: this.name, id, action: 'read' },
    );
    return res.data ? this.toRecord(res.data) : null;
  }

  /** Every row matching the plan's server filter (in pages), as records. */
  private async fetchAll(filter: string | null): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      let q = this.db.from(this.spec.readFrom).select(this.cols);
      if (filter) q = q.or(filter);
      q = q.order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, from + PAGE_SIZE - 1);
      const res = await run<Row[]>(q as unknown as PromiseLike<Result<Row[]>>, { collection: this.name, action: 'read' });
      const rows = res.data ?? [];
      for (const r of rows) out.push(this.toRecord(r));
      if (rows.length < PAGE_SIZE) return out;
    }
  }

  /** Whether any row matching `filter` keeps a value in `extra` for one of these columns. */
  private async anyOverrides(filter: string | null, columns: readonly string[]): Promise<boolean> {
    const overrides = overrideFilter(columns);
    if (!overrides) return false;
    const q = this.db.from(this.spec.readFrom).select('id').or(filter ? `and(or(${overrides}),${filter})` : overrides);
    const res = await run<Row[]>(q.limit(1) as unknown as PromiseLike<Result<Row[]>>, { collection: this.name, action: 'read' });
    return (res.data ?? []).length > 0;
  }

  async list(query: Query<T> = {}): Promise<T[]> {
    const plan = planQuery(this.spec, query);
    if (plan.empty) return [];
    const filter = combinedFilter(plan);
    const paged = query.limit !== undefined || (query.offset ?? 0) > 0;
    if (paged && !plan.clientOnly && plan.order !== null && !(await this.anyOverrides(filter, plan.columns))) {
      // The server can filter, order and page exactly.
      let q = this.db.from(this.spec.readFrom).select(this.cols);
      if (filter) q = q.or(filter);
      for (const o of plan.order) q = q.order(o.column, { ascending: o.ascending, nullsFirst: o.nullsFirst });
      q = q.order('created_at', { ascending: true }).order('id', { ascending: true });
      const start = Math.max(0, query.offset ?? 0);
      const count = query.limit === undefined ? undefined : Math.max(0, query.limit);
      if (count === 0) return [];
      if (count !== undefined && count <= PAGE_SIZE) {
        const res = await run<Row[]>(q.range(start, start + count - 1) as unknown as PromiseLike<Result<Row[]>>,
          { collection: this.name, action: 'read' });
        return (res.data ?? []).map(r => this.toRecord(r));
      }
    }
    // Otherwise: everything the server's (superset) filter finds, then the exact query here.
    return applyQuery(await this.fetchAll(filter), query);
  }

  async count(query: Query<T> = {}): Promise<number> {
    const plan = planQuery(this.spec, { where: query.where });
    if (plan.empty) return 0;
    const filter = combinedFilter(plan);
    if (!plan.clientOnly && !(await this.anyOverrides(filter, plan.columns))) {
      let q = this.db.from(this.spec.readFrom).select('id', { count: 'exact', head: true });
      if (filter) q = q.or(filter);
      const res = await run<null>(q as unknown as PromiseLike<Result<null>>, { collection: this.name, action: 'read' });
      return res.count ?? 0;
    }
    return applyQuery(await this.fetchAll(filter), { where: query.where }).length;
  }

  async insert(record: NewRecord<T>): Promise<T> {
    const input = record as unknown as Record<string, unknown>;
    const id = (input.id as string | undefined) ?? (this.spec.idType === 'uuid' ? newId() : 'settings');
    if (!validId(this.spec, id)) {
      throw new ValidationError(this.spec.idType === 'uuid'
        ? 'This record could not be saved: its id is not in the form Supabase needs. Nothing was saved.'
        : 'The settings record must have the id "settings". Nothing was saved.', { id: 'Not a valid id.' });
    }
    const row = recordToRow(this.spec, { ...input, id }, { withBase: false });
    const res = await run<Row>(
      this.db.from(this.spec.table).insert(row).select(this.cols).single() as unknown as PromiseLike<Result<Row>>,
      { collection: this.name, id, action: 'write' },
    );
    this.store.changed(this.name);
    return this.toRecord(res.data as Row);
  }

  /** After a write that changed no row: missing, changed by someone else, or not allowed? */
  private async whyNothingChanged(id: ID, expectedVersion: number | undefined): Promise<Error> {
    const cur = await this.get(id);
    if (!cur) return new NotFoundError(this.name, id);
    if (expectedVersion !== undefined && cur.version !== expectedVersion) {
      return new ConflictError(this.name, id, expectedVersion, cur.version);
    }
    return new PermissionError();
  }

  async update(id: ID, patch: RecordPatch<T>, options: WriteOptions = {}): Promise<T> {
    if (!validId(this.spec, id)) throw new NotFoundError(this.name, id);
    const row = patchToRow(this.spec, patch as unknown as Record<string, unknown>);
    let q = this.db.from(this.spec.table).update(row).eq('id', id);
    if (options.expectedVersion !== undefined) q = q.eq('version', options.expectedVersion);
    const res = await run<Row[]>(q.select(this.cols) as unknown as PromiseLike<Result<Row[]>>,
      { collection: this.name, id, action: 'write' });
    const rows = res.data ?? [];
    if (rows.length === 0) throw await this.whyNothingChanged(id, options.expectedVersion);
    this.store.changed(this.name);
    if (this.spec.readFrom !== this.spec.table) {
      // Read back through the same view as get(), so both give the same record.
      const back = await this.get(id);
      if (back) return back;
    }
    return this.toRecord(rows[0]);
  }

  async remove(id: ID, options: WriteOptions = {}): Promise<void> {
    if (!validId(this.spec, id)) throw new NotFoundError(this.name, id);
    let q = this.db.from(this.spec.table).delete().eq('id', id);
    if (options.expectedVersion !== undefined) q = q.eq('version', options.expectedVersion);
    const res = await run<Row[]>(q.select('id') as unknown as PromiseLike<Result<Row[]>>,
      { collection: this.name, id, action: 'write' });
    if ((res.data ?? []).length === 0) throw await this.whyNothingChanged(id, options.expectedVersion);
    this.store.changed(this.name);
  }

  async putMany(records: T[]): Promise<void> {
    if (!records.length) return;
    const rows: Row[] = [];
    for (const r of records) {
      if (!validId(this.spec, r.id)) {
        throw new ValidationError(`A ${this.name} record has an id Supabase cannot store (${String(r.id)}). Nothing was copied.`,
          { id: 'Not a valid id.' });
      }
      rows.push(recordToRow(this.spec, r as unknown as Record<string, unknown>, { withBase: true }));
    }
    for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
      const chunk = rows.slice(i, i + WRITE_CHUNK);
      await run<null>(
        this.db.from(this.spec.table).upsert(chunk, { onConflict: 'id' }).setHeader(RAW_WRITE_HEADER, '1') as unknown as PromiseLike<Result<null>>,
        { collection: this.name, action: 'write' },
      );
    }
    this.store.changed(this.name);
  }

  async clear(): Promise<void> {
    const res = await run<Row[]>(
      this.db.from(this.spec.table).delete().not('id', 'is', null).setHeader(RAW_WRITE_HEADER, '1').select('id') as unknown as PromiseLike<Result<Row[]>>,
      { collection: this.name, action: 'write' },
    );
    if ((res.data ?? []).length) this.store.changed(this.name);
  }
}

/** Keys of the BlobStore as object names in the bucket (Storage accepts only some characters). */
export function blobObjectName(key: string): string {
  if (/^[A-Za-z0-9_-]{1,200}$/.test(key)) return key;
  const bytes = new TextEncoder().encode(key);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.b64`;
}

export function blobKeyFromObjectName(name: string): string {
  if (!name.endsWith('.b64')) return name;
  const b64 = name.slice(0, -4).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

class SupabaseBlobs implements BlobStore {
  constructor(private readonly store: SupabaseStore) {}

  private get bucket() {
    return this.store.client.storage.from(ATTACHMENTS_BUCKET);
  }

  private fail(error: { message?: string; statusCode?: string | number; status?: number } | null, action: 'read' | 'write'): Error {
    const status = Number(error?.statusCode ?? error?.status ?? NaN);
    if (status === 403 || status === 401 || /row-level security|Unauthorized|not allowed/i.test(error?.message ?? '')) {
      return new PermissionError();
    }
    if (/Bucket not found/i.test(error?.message ?? '')) return new StorageError('not-ready', NOT_INSTALLED_MESSAGE, ERROR_KEY);
    return toScholaError({ message: error?.message }, Number.isFinite(status) ? status : undefined, { action });
  }

  async put(key: string, blob: Blob): Promise<void> {
    let res;
    try {
      res = await this.bucket.upload(blobObjectName(key), blob, { upsert: true, contentType: blob.type || 'application/octet-stream' });
    } catch (err) {
      throw fromThrown(err, { action: 'write' });
    }
    if (res.error) throw this.fail(res.error as never, 'write');
  }

  async get(key: string): Promise<Blob | null> {
    let res;
    try {
      res = await this.bucket.download(blobObjectName(key));
    } catch (err) {
      throw fromThrown(err, { action: 'read' });
    }
    if (res.error) {
      const e = res.error as { message?: string; statusCode?: string | number; status?: number };
      const status = Number(e.statusCode ?? e.status ?? NaN);
      if (status === 404 || status === 400 || /not found/i.test(e.message ?? '')) return null;
      throw this.fail(e, 'read');
    }
    return res.data;
  }

  async remove(key: string): Promise<void> {
    let res;
    try {
      res = await this.bucket.remove([blobObjectName(key)]);
    } catch (err) {
      throw fromThrown(err, { action: 'write' });
    }
    if (res.error) throw this.fail(res.error as never, 'write');
  }

  async keys(): Promise<string[]> {
    const out: string[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let res;
      try {
        res = await this.bucket.list('', { limit: PAGE_SIZE, offset, sortBy: { column: 'name', order: 'asc' } });
      } catch (err) {
        throw fromThrown(err, { action: 'read' });
      }
      if (res.error) throw this.fail(res.error as never, 'read');
      const items = (res.data ?? []).filter(o => o.id !== null);  // folders have no id
      for (const o of items) out.push(blobKeyFromObjectName(o.name));
      if ((res.data ?? []).length < PAGE_SIZE) return out;
    }
  }
}

interface Watch {
  listeners: Set<() => void>;
  channel?: RealtimeChannel;
  realtimeOk: boolean;
  timer?: ReturnType<typeof setInterval>;
  fingerprint?: string;
}

export class SupabaseStore implements DataStore {
  readonly kind = 'supabase' as const;
  readonly label: string;
  readonly capabilities: StoreCapabilities = {
    multiUser: true, enforcesPermissions: true, realtime: true, publicRegistration: true,
    scheduledJobs: true, attachments: true, transactions: false, offline: false,
  };
  readonly blobs: BlobStore;
  private readonly collections = new Map<CollectionName, SupabaseCollection<BaseRecord>>();
  private readonly watches = new Map<CollectionName, Watch>();
  private readonly realtime: boolean;
  private readonly pollIntervalMs: number;
  readonly server: boolean;
  private closed = false;

  constructor(readonly client: SupabaseClient, options: SupabaseStoreOptions = {}) {
    this.label = options.label ?? 'Supabase (online database)';
    this.realtime = options.realtime ?? true;
    this.pollIntervalMs = options.pollIntervalMs ?? 30_000;
    this.server = options.server ?? false;
    this.blobs = new SupabaseBlobs(this);
  }

  async open(): Promise<void> {
    this.closed = false;
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const [name, w] of this.watches) this.stopWatching(name, w);
    this.watches.clear();
  }

  collection<K extends CollectionName>(name: K): Collection<RecordTypes[K]> {
    let c = this.collections.get(name);
    if (!c) {
      c = new SupabaseCollection<BaseRecord>(name, this);
      this.collections.set(name, c);
    }
    return c as unknown as Collection<RecordTypes[K]>;
  }

  async health(): Promise<StoreHealth> {
    try {
      const res = await this.client.rpc('schola_status');
      if (res.error) {
        const err = toScholaError(res.error, res.status, { action: 'read' });
        return { ok: false, detail: err.message };
      }
      const s = (res.data ?? {}) as { installed?: boolean; schemaVersion?: number };
      if (!s.installed) return { ok: false, detail: NOT_INSTALLED_MESSAGE };
      if ((s.schemaVersion ?? 0) < SCHEMA_VERSION) {
        return { ok: false, detail: OUTDATED_MESSAGE };
      }
      return { ok: true, detail: 'Connected to the Supabase project. The database checks every request against the signed-in person\'s roles.' };
    } catch (err) {
      return { ok: false, detail: fromThrown(err, { action: 'read' }).message };
    }
  }

  // ── Change notifications ───────────────────────────────────────────────────

  subscribe(name: CollectionName, listener: () => void): () => void {
    let w = this.watches.get(name);
    if (!w) {
      w = { listeners: new Set(), realtimeOk: false };
      this.watches.set(name, w);
      this.startWatching(name, w);
    }
    w.listeners.add(listener);
    return () => {
      const cur = this.watches.get(name);
      if (!cur) return;
      cur.listeners.delete(listener);
      if (cur.listeners.size === 0) {
        this.stopWatching(name, cur);
        this.watches.delete(name);
      }
    };
  }

  /**
   * The signed-in account changed (signed in, signed out, became administrator):
   * what may be read is different now, so every screen reads again.
   */
  accountChanged(): void {
    for (const w of this.watches.values()) {
      w.fingerprint = undefined;
      this.emit(w);
    }
  }

  /** Called after this app changed a collection. */
  changed(name: CollectionName): void {
    const w = this.watches.get(name);
    if (!w) return;
    w.fingerprint = undefined;
    this.emit(w);
  }

  private emit(w: Watch): void {
    for (const l of [...w.listeners]) {
      try { l(); } catch { /* a listener's failure must not break the store */ }
    }
  }

  private startWatching(name: CollectionName, w: Watch): void {
    const spec = TABLE_SPECS[name];
    if (this.realtime && !this.closed) {
      try {
        w.channel = this.client
          .channel(`schola-${spec.table}-${Math.random().toString(36).slice(2)}`)
          .on('postgres_changes' as never, { event: '*', schema: 'public', table: spec.table } as never, () => this.emit(w))
          .subscribe((status: string) => {
            w.realtimeOk = status === 'SUBSCRIBED';
          });
      } catch {
        w.channel = undefined;
      }
    }
    // People are read through a view; Realtime sends their changes only to
    // roles that may read the table itself, so the others look for changes.
    if (this.pollIntervalMs > 0) {
      w.timer = setInterval(() => {
        if (w.realtimeOk && spec.readFrom === spec.table) return;
        void this.poll(name, w);
      }, this.pollIntervalMs);
    }
  }

  private stopWatching(_name: CollectionName, w: Watch): void {
    if (w.timer) clearInterval(w.timer);
    w.timer = undefined;
    if (w.channel) {
      const ch = w.channel;
      w.channel = undefined;
      void this.client.removeChannel(ch).catch(() => undefined);
    }
  }

  /** Looks for changes made elsewhere: newest change time and number of records. */
  private async poll(name: CollectionName, w: Watch): Promise<void> {
    const spec = TABLE_SPECS[name];
    try {
      const [latest, total] = await Promise.all([
        this.client.from(spec.readFrom).select('updated_at').order('updated_at', { ascending: false }).limit(1),
        this.client.from(spec.readFrom).select('id', { count: 'exact', head: true }),
      ]);
      if (latest.error || total.error) return;
      const fp = `${(latest.data?.[0] as Row | undefined)?.updated_at ?? ''}|${total.count ?? 0}`;
      if (w.fingerprint !== undefined && fp !== w.fingerprint) this.emit(w);
      w.fingerprint = fp;
    } catch {
      /* offline: try again next time */
    }
  }
}

export { run as runSupabaseRequest };
