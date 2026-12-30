/**
 * Writing, reading and restoring Schola backup files (format in src/core/backup.ts).
 *
 * A restore never reports success unless the data read back from the store
 * matches the backup (record counts and checksum, and the attachment files).
 * If anything goes wrong, the data that was there before is put back; if
 * even that fails, the error says so (StorageError.rollbackFailed).
 */
import {
  BACKUP_FORMAT, BACKUP_FORMAT_VERSION, collectionsChecksum,
  type BackupAttachment, type BackupCollections, type BackupFile,
} from '../core/backup';
import { StorageError, ValidationError } from '../core/errors';
import type { BaseRecord, CollectionName } from '../core/model';
import { COLLECTIONS } from '../core/model';
import type { DataStore } from '../core/store';
import { localISODate } from '../core/text';
import { readBlobBytes } from './browser/idb';

export interface TransferReport {
  /** Records written and checked, per collection (collections in `skipped` are left out). */
  counts: Partial<Record<CollectionName, number>>;
  /** Checksum of the collections that were written (all of them unless some were skipped). */
  checksum: string;
  attachments: number;
  /** Collections the target keeps for itself: neither replaced nor checked (see collectionsLeftAlone). */
  skipped?: CollectionName[];
}

/**
 * Collections that restores and moves leave alone in this store. Where a
 * server keeps the staff accounts and checks every request (Supabase), the
 * `users` collection belongs to that server's sign-in: replacing it would
 * delete the signed-in administrator's own account (the database refuses),
 * and another mode's accounts or local lock mean nothing there. Staff are
 * added there on the Users & roles page instead.
 */
export function collectionsLeftAlone(store: DataStore): CollectionName[] {
  return store.capabilities.enforcesPermissions ? ['users'] : [];
}

/**
 * Every collection except `skip`, a missing one as an empty list: the same
 * shape readAllCollections gives, so checksums of both sides compare.
 */
function comparable(collections: BackupCollections, skip: readonly CollectionName[]): BackupCollections {
  const out: BackupCollections = {};
  for (const name of COLLECTIONS) {
    if (!skip.includes(name)) (out as Record<string, unknown>)[name] = collections[name] ?? [];
  }
  return out;
}

export type ProgressFn = (message: string) => void;

/** Plain-language names for progress messages and summaries. */
export const COLLECTION_LABELS: Record<CollectionName, string> = {
  settings: 'settings',
  users: 'user accounts',
  terms: 'terms',
  series: 'numbering series',
  presenters: 'presenters',
  hosts: 'hosts',
  venues: 'venues',
  attachments: 'attached files (list)',
  offerings: 'offerings',
  people: 'people',
  registrations: 'registrations',
  enrollments: 'enrollments',
  batches: 'deposit batches',
  payments: 'payments',
  expenses: 'expenses',
  sessions: 'meeting records',
  attendance: 'attendance marks',
  bookings: 'bookings',
  documents: 'council records',
  awards: 'award applications',
  videos: 'recordings',
  savedReports: 'saved reports',
  catalogs: 'catalogs',
  messages: 'messages',
  audit: 'audit trail entries',
};

function appVersionDefault(): string {
  try {
    return typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '2.0.0';
  } catch {
    return '2.0.0';
  }
}

// ── base64 (no dependency on btoa for large files) ──────────────────────────

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += `${B64[(n >> 18) & 63]}${B64[(n >> 12) & 63]}==`;
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += `${B64[(n >> 18) & 63]}${B64[(n >> 12) & 63]}${B64[(n >> 6) & 63]}=`;
  }
  return out;
}

const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

export function base64ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const clean = text.replace(/\s+/g, '');
  if (clean.length % 4 !== 0 || !B64_RE.test(clean)) throw new Error('Not base64 text.');
  const lookup = new Map<string, number>([...B64].map((c, i) => [c, i]));
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = lookup.get(clean[i]) ?? 0;
    const b = lookup.get(clean[i + 1]) ?? 0;
    const c = lookup.get(clean[i + 2]) ?? 0;
    const d = lookup.get(clean[i + 3]) ?? 0;
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

// ── Reading everything ──────────────────────────────────────────────────────

/** Every record of every collection (except `skip`), in COLLECTIONS order. */
export async function readAllCollections(store: DataStore, skip: readonly CollectionName[] = []): Promise<BackupCollections> {
  const out: BackupCollections = {};
  for (const name of COLLECTIONS) {
    if (skip.includes(name)) continue;
    (out as Record<string, BaseRecord[]>)[name] = await store.collection(name).list();
  }
  return out;
}

function countsOf(collections: BackupCollections, skip: readonly CollectionName[] = []): Partial<Record<CollectionName, number>> {
  const counts: Partial<Record<CollectionName, number>> = {};
  for (const name of COLLECTIONS) if (!skip.includes(name)) counts[name] = collections[name]?.length ?? 0;
  return counts;
}

async function readAttachments(store: DataStore): Promise<BackupAttachment[]> {
  if (!store.blobs) return [];
  const keys = [...(await store.blobs.keys())].sort();
  const out: BackupAttachment[] = [];
  for (const key of keys) {
    const blob = await store.blobs.get(key);
    if (!blob) continue;
    out.push({ key, mimeType: blob.type || 'application/octet-stream', base64: bytesToBase64(await readBlobBytes(blob)) });
  }
  return out;
}

/** Reads every collection (and attachment) into a backup file. */
export async function createBackup(store: DataStore, opts: { appVersion?: string } = {}): Promise<BackupFile> {
  const collections = await readAllCollections(store);
  const attachments = await readAttachments(store);
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    appVersion: opts.appVersion ?? appVersionDefault(),
    source: { kind: store.kind, label: store.label },
    collections,
    counts: countsOf(collections),
    checksum: collectionsChecksum(collections),
    attachments,
  };
}

/** The backup as the text of a .json file. */
export function backupToText(file: BackupFile): string {
  return JSON.stringify(file);
}

// ── Checking a file ─────────────────────────────────────────────────────────

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const NOT_A_BACKUP = 'This file is not a Schola backup. Choose a file whose name starts with "schola-backup".';

/** Checks a backup's structure, counts and checksum. Throws ValidationError with a plain reason. */
export function validateBackup(value: unknown): BackupFile {
  if (!isObject(value)) throw new ValidationError(NOT_A_BACKUP);
  if (value.format !== BACKUP_FORMAT) throw new ValidationError(NOT_A_BACKUP);
  if (value.formatVersion !== BACKUP_FORMAT_VERSION) {
    if (typeof value.formatVersion === 'number' && value.formatVersion > BACKUP_FORMAT_VERSION) {
      throw new ValidationError('This backup was made by a newer version of Schola. Update Schola on this device, then try again.');
    }
    throw new ValidationError(
      'This backup was made by an older version of Schola and cannot be restored here. ' +
      'If it came from Schola 1.x on this device, use "Import from Schola 1.x" instead.',
    );
  }
  if (!isObject(value.collections)) throw new ValidationError('This backup file is damaged: it has no records section.');
  if (!isObject(value.counts)) throw new ValidationError('This backup file is damaged: it has no record counts.');
  if (typeof value.checksum !== 'string') throw new ValidationError('This backup file is damaged: it has no checksum.');

  const known = COLLECTIONS as readonly string[];
  for (const name of Object.keys(value.collections)) {
    if (!known.includes(name)) {
      throw new ValidationError(`This backup contains a kind of record this version of Schola does not know ("${name}"). It may come from a newer version of Schola.`);
    }
  }
  for (const name of Object.keys(value.counts)) {
    if (!known.includes(name)) {
      throw new ValidationError(`This backup lists a kind of record this version of Schola does not know ("${name}").`);
    }
  }
  const collections = value.collections as Record<string, unknown>;
  const counts = value.counts as Record<string, unknown>;
  for (const name of COLLECTIONS) {
    const rows = collections[name];
    const label = COLLECTION_LABELS[name];
    if (rows !== undefined && !Array.isArray(rows)) throw new ValidationError(`This backup file is damaged: the ${label} are not a list.`);
    const list = (rows ?? []) as unknown[];
    const ids = new Set<string>();
    for (const r of list) {
      if (!isObject(r) || typeof r.id !== 'string' || !r.id) {
        throw new ValidationError(`This backup file is damaged: one of the ${label} has no id.`);
      }
      if (ids.has(r.id)) throw new ValidationError(`This backup file is damaged: it contains the same ${label} record twice.`);
      ids.add(r.id);
    }
    const expected = counts[name] ?? 0;
    if (typeof expected !== 'number' || expected !== list.length) {
      throw new ValidationError(
        `This backup file is incomplete or damaged: it should hold ${String(expected)} ${label} but holds ${list.length}. It was not restored.`,
      );
    }
  }
  if (collectionsChecksum(value.collections as BackupCollections) !== value.checksum) {
    throw new ValidationError(
      'This backup file has been changed or damaged since it was made (its checksum does not match), so it was not restored. ' +
      'Try another copy of the backup.',
    );
  }
  if (value.attachments !== undefined) {
    if (!Array.isArray(value.attachments)) throw new ValidationError('This backup file is damaged: the attached files are not a list.');
    const keys = new Set<string>();
    for (const a of value.attachments) {
      if (!isObject(a) || typeof a.key !== 'string' || !a.key || typeof a.mimeType !== 'string' || typeof a.base64 !== 'string'
        || a.base64.replace(/\s+/g, '').length % 4 !== 0 || !B64_RE.test(a.base64.replace(/\s+/g, ''))) {
        throw new ValidationError('This backup file is damaged: one of the attached files cannot be read.');
      }
      if (keys.has(a.key)) throw new ValidationError('This backup file is damaged: it contains the same attached file twice.');
      keys.add(a.key);
    }
  }
  return value as unknown as BackupFile;
}

/** Parses and checks a backup file's text. Throws ValidationError with a plain-language reason. */
export function parseBackup(text: string): BackupFile {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ValidationError(`${NOT_A_BACKUP} (It could not be read as a backup file.)`);
  }
  return validateBackup(value);
}

/** A short summary of what a backup holds, e.g. for the confirmation dialog. */
export function describeBackupContents(file: BackupFile): { label: string; count: number }[] {
  return COLLECTIONS
    .map(name => ({ label: COLLECTION_LABELS[name], count: file.collections[name]?.length ?? 0 }))
    .filter(x => x.count > 0);
}

// ── Writing everything ──────────────────────────────────────────────────────

interface Contents {
  collections: BackupCollections;
  attachments: BackupAttachment[];
}

/**
 * Replaces everything in `store` with `contents`: clears every collection
 * (dependents first) and writes the records in COLLECTIONS order; attached
 * files not in `contents` are removed. Collections the store keeps for itself
 * (collectionsLeftAlone) are neither cleared nor written. Inside one
 * transaction when the store offers transactions.
 */
export async function replaceAllData(store: DataStore, contents: Contents, onProgress?: ProgressFn): Promise<void> {
  if (contents.attachments.length && !store.blobs) {
    throw new ValidationError(`This storage cannot keep attached files, and the data includes ${contents.attachments.length}. Nothing was changed.`);
  }
  const files = contents.attachments.map(a => ({
    key: a.key,
    blob: new Blob([base64ToBytes(a.base64)], { type: a.mimeType }),
  }));
  const skip = collectionsLeftAlone(store);
  const work = async (target: DataStore) => {
    for (const name of [...COLLECTIONS].reverse()) if (!skip.includes(name)) await target.collection(name).clear();
    for (const name of COLLECTIONS) {
      if (skip.includes(name)) continue;
      const rows = contents.collections[name] ?? [];
      if (!rows.length) continue;
      onProgress?.(`Writing ${rows.length} ${COLLECTION_LABELS[name]}…`);
      await target.collection(name).putMany(rows as never);
    }
    if (target.blobs) {
      const keep = new Set(files.map(f => f.key));
      for (const key of await target.blobs.keys()) if (!keep.has(key)) await target.blobs.remove(key);
      if (files.length) onProgress?.(`Writing ${files.length} attached file${files.length === 1 ? '' : 's'}…`);
      for (const f of files) await target.blobs.put(f.key, f.blob);
    }
  };
  if (store.transaction) await store.transaction(work);
  else await work(store);
}

/**
 * What the store holds now, compared with what it should hold. Throws
 * StorageError('verify-failed') on any difference. Collections the store keeps
 * for itself (collectionsLeftAlone) are not compared, on either side.
 */
export async function verifyStoreMatches(
  store: DataStore, expected: { collections: BackupCollections; attachments: BackupAttachment[] },
): Promise<TransferReport> {
  const skip = collectionsLeftAlone(store);
  const actual = await readAllCollections(store, skip);
  const counts = countsOf(actual, skip);
  for (const name of COLLECTIONS) {
    if (skip.includes(name)) continue;
    const want = expected.collections[name]?.length ?? 0;
    if ((counts[name] ?? 0) !== want) {
      throw new StorageError('verify-failed',
        `When the data was checked afterwards, ${counts[name] ?? 0} ${COLLECTION_LABELS[name]} were found instead of ${want}.`);
    }
  }
  const checksum = collectionsChecksum(actual);
  const wantChecksum = collectionsChecksum(comparable(expected.collections, skip));
  if (checksum !== wantChecksum) {
    throw new StorageError('verify-failed', 'When the data was checked afterwards, some records were not exactly as they should be.');
  }
  let attachments = 0;
  if (store.blobs) {
    const keys = new Set(await store.blobs.keys());
    const wantKeys = new Set(expected.attachments.map(a => a.key));
    if (keys.size !== wantKeys.size || [...wantKeys].some(k => !keys.has(k))) {
      throw new StorageError('verify-failed', 'When the data was checked afterwards, the attached files did not match.');
    }
    for (const a of expected.attachments) {
      const blob = await store.blobs.get(a.key);
      const bytes = blob ? await readBlobBytes(blob) : null;
      if (!bytes || bytesToBase64(bytes) !== a.base64.replace(/\s+/g, '')) {
        throw new StorageError('verify-failed', 'When the data was checked afterwards, an attached file was not exactly as it should be.');
      }
    }
    attachments = keys.size;
  } else if (expected.attachments.length) {
    throw new StorageError('verify-failed', 'This storage cannot keep attached files.');
  }
  return skip.length ? { counts, checksum, attachments, skipped: [...skip] } : { counts, checksum, attachments };
}

/** True when the store still holds exactly `contents` (used to decide whether a rollback is needed). */
async function stillMatches(store: DataStore, contents: Contents): Promise<boolean> {
  try {
    await verifyStoreMatches(store, contents);
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes `contents` into `store` and verifies it. On any failure, puts back
 * `previous` (when given) and verifies that too. Throws:
 *  - the original error (nothing changed) when the earlier data is intact;
 *  - StorageError with rollbackFailed = true when it could not be put back.
 */
export async function replaceAndVerify(
  store: DataStore, contents: Contents, previous: Contents | null, onProgress?: ProgressFn,
): Promise<TransferReport> {
  try {
    await replaceAllData(store, contents, onProgress);
    onProgress?.('Checking that everything was saved correctly…');
    return await verifyStoreMatches(store, contents);
  } catch (err) {
    if (!previous) throw err;
    if (await stillMatches(store, previous)) throw err;
    onProgress?.('Something went wrong. Putting back the data that was there before…');
    try {
      await replaceAllData(store, previous);
      await verifyStoreMatches(store, previous);
    } catch {
      const failure = new StorageError(
        'write-failed',
        'The restore failed, and putting back the data that was there before also failed. The data on this device may be incomplete. ' +
        'Do not enter anything new. Restore again from your most recent backup file, or ask for help.',
      );
      failure.rollbackFailed = true;
      throw failure;
    }
    throw err;
  }
}

/**
 * Replaces all data in `store` with the backup's, then reads it back and
 * checks counts and checksum. Throws (with nothing claimed as saved) on any mismatch.
 */
export async function restoreBackup(store: DataStore, file: BackupFile, opts: { onProgress?: ProgressFn } = {}): Promise<TransferReport> {
  const onProgress = opts.onProgress;
  onProgress?.('Checking the backup file…');
  validateBackup(file);
  const contents: Contents = { collections: file.collections, attachments: file.attachments ?? [] };
  if (contents.attachments.length && !store.blobs) {
    throw new ValidationError(`This storage cannot keep attached files, and the backup includes ${contents.attachments.length}. Nothing was changed.`);
  }
  onProgress?.('Keeping a copy of the current data in case something goes wrong…');
  const snapshot = await createBackup(store);
  const previous: Contents = { collections: snapshot.collections, attachments: snapshot.attachments ?? [] };
  try {
    const report = await replaceAndVerify(store, contents, previous, onProgress);
    onProgress?.('Done. Everything was restored and checked.');
    return report;
  } catch (err) {
    if (err instanceof StorageError && err.code === 'verify-failed') {
      throw new StorageError('verify-failed', `${err.message} The data that was there before has been put back; nothing was changed.`);
    }
    throw err;
  }
}

/** e.g. "schola-backup-2026-12-20.json" (the date on this device's calendar). */
export function backupFileName(date: Date = new Date()): string {
  return `schola-backup-${localISODate(date)}.json`;
}
