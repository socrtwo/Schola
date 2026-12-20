import { DomainError, StorageError } from '../domain/errors';
import { sumCents } from '../domain/money';
import { sha256Hex } from '../domain/sha256';
import {
  COLLECTIONS, DEFAULT_SETTINGS, SCHEMA_VERSION, type Attachment, type CollectionName, type Db,
} from '../domain/types';
import {
  base64ToBytes, bytesToBase64, clearAttachments, getAttachmentData, listAttachments, putAttachment,
} from './attachments';
import { APP_VERSION, getDb, getStatus, mutate, reloadFromStorage, replaceDb, SAFETY_KEY } from './db';
import { buildDemoDb, emptyDb } from './demo';
import { integrityWarnings, validateDbShape } from './integrity';
import { commitRaw, getStorage, NS, readRaw } from './kv';
import { LEGACY_KEYS } from './migrate';
import { effectiveCents } from './payments';

/**
 * Backup and restore.
 *
 * A backup is one JSON file holding every record plus attached files, with a
 * checksum so damage is detected before anything is loaded. Restoring never
 * happens blind: the file is validated and summarised first, and the data
 * being replaced is copied aside so the restore can be undone.
 */

export const BACKUP_FORMAT = 'schola-backup';
export const BACKUP_FORMAT_VERSION = 1;

export interface BackupAttachment extends Attachment { dataBase64: string }

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  appVersion: string;
  /** ISO timestamp. */
  createdAt: string;
  dataset: 'demo' | 'own';
  counts: Record<string, number>;
  /** "sha256:<hex>" of the data and attachments. */
  checksum: string;
  data: Db;
  attachments: BackupAttachment[];
}

function countsOf(db: Db): Record<string, number> {
  return Object.fromEntries(COLLECTIONS.map(name => [name, db[name].length]));
}

function checksumOf(data: Db, attachments: BackupAttachment[]): string {
  return `sha256:${sha256Hex(JSON.stringify({ data, attachments }))}`;
}

export function buildBackup(db: Db, attachments: BackupAttachment[], appVersion: string, now = Date.now()): BackupFile {
  // Round-trip through JSON so the checksum is computed over exactly what will be written.
  const data = JSON.parse(JSON.stringify(db)) as Db;
  const files = JSON.parse(JSON.stringify(attachments)) as BackupAttachment[];
  return {
    format: BACKUP_FORMAT, formatVersion: BACKUP_FORMAT_VERSION, schemaVersion: SCHEMA_VERSION,
    appVersion, createdAt: new Date(now).toISOString(), dataset: db.meta.dataset,
    counts: { ...countsOf(data), attachments: files.length },
    checksum: checksumOf(data, files), data, attachments: files,
  };
}

export function backupFileName(now = Date.now()): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  return `schola-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}

export interface BackupPreview {
  createdAt: string;
  appVersion: string;
  dataset: 'demo' | 'own';
  counts: Record<string, number>;
  attachmentCount: number;
  attachmentBytes: number;
  ledgerTotalCents: number;
  /** 'ok' = file is intact; 'mismatch' = damaged or edited since it was made; 'missing' = no checksum in the file. */
  checksum: 'ok' | 'mismatch' | 'missing';
  /** Things a person should know before restoring (they do not block the restore). */
  warnings: string[];
}

export type ParsedBackup =
  | { ok: true; backup: BackupFile; preview: BackupPreview }
  | { ok: false; error: string; problems?: string[] };

/** Read and validate a backup file. Nothing is changed on the device. */
export function parseBackup(text: string): ParsedBackup {
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { return { ok: false, error: 'This file is not a Schola backup (it is not readable, or it was cut short while copying).' }; }
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObj(raw) || raw.format !== BACKUP_FORMAT) {
    return { ok: false, error: 'This file is not a Schola backup. Choose a file whose name starts with "schola-backup".' };
  }
  if (typeof raw.formatVersion !== 'number' || raw.formatVersion > BACKUP_FORMAT_VERSION
    || typeof raw.schemaVersion !== 'number' || raw.schemaVersion > SCHEMA_VERSION) {
    return { ok: false, error: 'This backup was made by a newer version of Schola. Update Schola on this device, then restore it.' };
  }
  const problems = validateDbShape(raw.data);
  const attachments = raw.attachments === undefined ? [] : raw.attachments;
  if (!Array.isArray(attachments) || !attachments.every(a => isObj(a) && typeof a.id === 'string'
    && typeof a.courseId === 'string' && typeof a.name === 'string' && typeof a.dataBase64 === 'string')) {
    problems.push('The attached files in this backup are damaged.');
  }
  if (problems.length) {
    return { ok: false, error: 'This backup cannot be restored because parts of it are damaged.', problems };
  }
  const data = raw.data as Db;
  const files = attachments as BackupAttachment[];
  data.settings = { ...DEFAULT_SETTINGS, ...data.settings };
  data.meta = { ...data.meta, schemaVersion: SCHEMA_VERSION, dataset: data.meta.dataset === 'demo' ? 'demo' : 'own' };

  const checksum: BackupPreview['checksum'] = typeof raw.checksum !== 'string' ? 'missing'
    : raw.checksum === checksumOf(raw.data as Db, files) ? 'ok' : 'mismatch';
  const warnings = integrityWarnings(data);
  if (checksum === 'mismatch') {
    warnings.unshift('The file has changed since the backup was made (it was edited or damaged). Restore it only if you made the change yourself.');
  }
  const backup: BackupFile = {
    format: BACKUP_FORMAT, formatVersion: raw.formatVersion, schemaVersion: SCHEMA_VERSION,
    appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : 'unknown',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    dataset: data.meta.dataset, counts: { ...countsOf(data), attachments: files.length },
    checksum: typeof raw.checksum === 'string' ? raw.checksum : '', data, attachments: files,
  };
  return {
    ok: true, backup,
    preview: {
      createdAt: backup.createdAt, appVersion: backup.appVersion, dataset: backup.dataset,
      counts: backup.counts, attachmentCount: files.length,
      attachmentBytes: sumCents(files.map(f => Math.floor(f.dataBase64.length * 3 / 4))),
      ledgerTotalCents: sumCents(data.payments.map(effectiveCents)),
      checksum, warnings,
    },
  };
}

export interface MergeResult {
  db: Db;
  added: Record<CollectionName, number>;
  skipped: Record<CollectionName, number>;
  warnings: string[];
}

/**
 * Combine a backup with the data already on this device without replacing
 * anything: records whose ids are new are added, everything already here is
 * left exactly as it is. Used to bring registrations taken on another device
 * (a front-desk laptop, say) onto the office computer.
 */
export function mergeDb(current: Db, incoming: Db): MergeResult {
  const db = JSON.parse(JSON.stringify(current)) as Db;
  const zero = () => Object.fromEntries(COLLECTIONS.map(n => [n, 0])) as Record<CollectionName, number>;
  const added = zero();
  const skipped = zero();
  const warnings: string[] = [];
  const skipDemo = db.meta.dataset === 'own';
  let demoSkipped = 0;

  const addNew = <K extends CollectionName>(name: K, accept: (r: Db[K][number]) => boolean = () => true) => {
    const have = new Set((db[name] as { id: string }[]).map(r => r.id));
    for (const r of incoming[name] as Db[K][number][]) {
      const rec = r as { id: string; demo?: boolean };
      if (skipDemo && rec.demo) { demoSkipped++; skipped[name]++; continue; }
      if (have.has(rec.id) || !accept(r)) { skipped[name]++; continue; }
      (db[name] as unknown[]).push(JSON.parse(JSON.stringify(r)));
      have.add(rec.id);
      added[name]++;
    }
  };

  addNew('students');
  addNew('courses');
  const students = new Set(db.students.map(s => s.id));
  const courses = new Set(db.courses.map(c => c.id));
  const active = new Set(db.enrollments.filter(e => e.status === 'enrolled').map(e => `${e.studentId}\u0000${e.courseId}`));
  addNew('enrollments', e => {
    if (!students.has(e.studentId) || !courses.has(e.courseId)) return false;
    const key = `${e.studentId}\u0000${e.courseId}`;
    if (e.status === 'enrolled') { if (active.has(key)) return false; active.add(key); }
    return true;
  });
  const external = new Set(db.payments.filter(p => p.externalId).map(p => p.externalId));
  const incomingBatchIds = new Set(incoming.batches.map(b => b.id));
  const existingBatchIds = new Set(db.batches.map(b => b.id));
  addNew('payments', p => {
    if (p.externalId && external.has(p.externalId)) return false;
    if (p.studentId && !students.has(p.studentId)) return false;
    if (p.externalId) external.add(p.externalId);
    return true;
  });
  addNew('registrations', r => students.has(r.studentId));
  const sessions = new Set(db.attendance.map(a => `${a.courseId}\u0000${a.sessionDate}`));
  addNew('attendance', a => {
    const key = `${a.courseId}\u0000${a.sessionDate}`;
    if (!courses.has(a.courseId) || sessions.has(key)) return false;
    sessions.add(key);
    return true;
  });
  addNew('batches');
  addNew('contacts');
  addNew('reminderLog');

  // Keep batch links consistent: a payment belongs to a batch only if that batch lists it.
  const batchById = new Map(db.batches.map(b => [b.id, b]));
  for (const p of db.payments) {
    if (!p.batchId) continue;
    const b = batchById.get(p.batchId);
    if (!b || !b.paymentIds.includes(p.id)) p.batchId = undefined;
  }
  const paymentById = new Map(db.payments.map(p => [p.id, p]));
  for (const b of db.batches) {
    if (existingBatchIds.has(b.id) || !incomingBatchIds.has(b.id)) continue;
    b.paymentIds = b.paymentIds.filter(id => paymentById.get(id)?.batchId === b.id);
  }
  // Session money whose session was not added must not be counted.
  const sessionIds = new Set(db.attendance.map(a => a.id));
  const orphaned = db.payments.filter(p => p.sessionId && !sessionIds.has(p.sessionId));
  if (orphaned.length) {
    const drop = new Set(orphaned.map(p => p.id));
    db.payments = db.payments.filter(p => !drop.has(p.id));
    added.payments -= orphaned.length;
    skipped.payments += orphaned.length;
  }

  if (demoSkipped) warnings.push(`${demoSkipped} demonstration record(s) in the file were left out, because this device holds real data.`);
  for (const c of db.courses) {
    const n = db.enrollments.filter(e => e.courseId === c.id && e.status === 'enrolled').length;
    if (n > c.capacity) warnings.push(`"${c.title}" now has ${n} people enrolled for ${c.capacity} places.`);
  }
  warnings.push(...integrityWarnings(db));
  return { db, added, skipped, warnings };
}

/* ---------- Safety copy (undo for restore / start over) ---------- */

export interface SafetySnapshot { savedAt: number; reason: string; db: Db }

/** Copy the current data aside before replacing it. Returns false when there is no room for the copy. */
export function saveSafetySnapshot(reason: string, now = Date.now()): boolean {
  if (getStatus() !== 'ready') return false;
  const snapshot: SafetySnapshot = { savedAt: now, reason, db: getDb() };
  try { commitRaw(new Map([[SAFETY_KEY, JSON.stringify(snapshot)]])); return true; }
  catch { return false; }
}

export function readSafetySnapshot(): SafetySnapshot | null {
  try {
    const text = readRaw(SAFETY_KEY);
    if (!text) return null;
    const snap = JSON.parse(text) as SafetySnapshot;
    return validateDbShape(snap.db).length === 0 ? snap : null;
  } catch { return null; }
}

export function clearSafetySnapshot(): void {
  try { commitRaw(new Map([[SAFETY_KEY, null]])); } catch { /* nothing to clear */ }
}

/** Put back the data that was replaced by the last restore or "start over". */
export function undoLastReplace(): void {
  const snap = readSafetySnapshot();
  if (!snap) throw new DomainError('no-snapshot', 'There is no earlier copy to go back to.');
  replaceDb(snap.db);
  clearSafetySnapshot();
}

/* ---------- Whole-device operations ---------- */

/** Gather every record and attached file into a backup. */
export async function exportBackup(now = Date.now()): Promise<{ backup: BackupFile; text: string; fileName: string; attachmentErrors: number }> {
  if (getStatus() !== 'ready') throw new StorageError('not-ready', 'There is no database to back up yet.');
  const files: BackupAttachment[] = [];
  let attachmentErrors = 0;
  let metas: Attachment[] = [];
  try { metas = await listAttachments(); } catch { attachmentErrors++; }
  for (const meta of metas) {
    try {
      const data = await getAttachmentData(meta.id);
      if (!data) { attachmentErrors++; continue; }
      files.push({ ...meta, dataBase64: bytesToBase64(data) });
    } catch { attachmentErrors++; }
  }
  const backup = buildBackup(getDb(), files, APP_VERSION, now);
  return { backup, text: JSON.stringify(backup), fileName: backupFileName(now), attachmentErrors };
}

/** Note that a backup file was produced, without counting it as a change to the data. */
export function recordBackupMade(now = Date.now()): void {
  mutate(db => { db.meta.lastBackupAt = now; }, { touch: false });
}

export interface RestoreResult {
  mode: 'replace' | 'merge';
  /** Whether the data that was on the device was copied aside so the restore can be undone. */
  undoAvailable: boolean;
  attachmentsRestored: number;
  attachmentsFailed: number;
  merge?: Pick<MergeResult, 'added' | 'skipped' | 'warnings'>;
}

/**
 * What to do about the undo copy when replacing the data on the device.
 *  - 'require': refuse (code `no-undo-copy`) unless the current records were copied aside first.
 *  - 'try': copy them aside if there is room; carry on either way.
 *  - 'skip': keep no undo copy (and drop an older one, to make room).
 */
export type UndoPolicy = 'require' | 'try' | 'skip';

export function hasRecords(db: Db): boolean {
  return COLLECTIONS.some(name => db[name].length > 0);
}

const NO_UNDO_MESSAGE = 'There is not enough free space on this device to keep an undo copy of the records that are here now.';

/**
 * Swap in a whole new database, keeping an undo copy of the old one according
 * to `undo`. Either the swap happens completely or the old data is untouched.
 */
function replaceWithUndo(next: Db, reason: string, undo: UndoPolicy, now: number): boolean {
  const worthKeeping = getStatus() === 'ready' && hasRecords(getDb());
  let saved = false;
  if (undo === 'skip') {
    clearSafetySnapshot();
  } else if (worthKeeping) {
    saved = saveSafetySnapshot(reason, now);
    if (!saved && undo === 'require') throw new DomainError('no-undo-copy', NO_UNDO_MESSAGE);
  }
  try {
    replaceDb(next);
  } catch (err) {
    if (saved && err instanceof StorageError) {
      // The undo copy itself may be what filled the device. Remove it (the
      // current records are untouched) and say so, so the person can choose.
      clearSafetySnapshot();
      if (undo === 'require') throw new DomainError('no-undo-copy', NO_UNDO_MESSAGE);
    }
    throw err;
  }
  return saved;
}

/**
 * Load a validated backup. Records are written as one all-or-nothing step; if
 * the device refuses, the existing data is untouched and an error is thrown.
 */
export async function restoreBackup(
  backup: BackupFile, mode: 'replace' | 'merge', now = Date.now(), undo: UndoPolicy = 'try',
): Promise<RestoreResult> {
  let merge: RestoreResult['merge'];
  let undoAvailable: boolean;
  if (mode === 'merge') {
    if (getStatus() !== 'ready') throw new StorageError('not-ready', 'Set up the database before merging a backup into it.');
    const result = mergeDb(getDb(), backup.data);
    undoAvailable = replaceWithUndo(result.db, 'before merging a backup', undo, now);
    merge = { added: result.added, skipped: result.skipped, warnings: result.warnings };
  } else {
    undoAvailable = replaceWithUndo(backup.data, 'before restoring a backup', undo, now);
  }
  let attachmentsRestored = 0;
  let attachmentsFailed = 0;
  const courses = new Set(getDb().courses.map(c => c.id));
  for (const file of backup.attachments) {
    if (!courses.has(file.courseId)) continue;
    try {
      const { dataBase64, ...meta } = file;
      await putAttachment(meta, base64ToBytes(dataBase64));
      attachmentsRestored++;
    } catch { attachmentsFailed++; }
  }
  return { mode, undoAvailable, attachmentsRestored, attachmentsFailed, merge };
}

/** Replace everything with an empty database (or the demonstration data), keeping an undo copy. */
export function startOver(dataset: 'demo' | 'own', now = Date.now(), undo: UndoPolicy = 'try'): { undoAvailable: boolean } {
  const next = dataset === 'demo' ? buildDemoDb(APP_VERSION, now) : emptyDb('own', APP_VERSION, now);
  const reason = dataset === 'demo' ? 'before loading demonstration data' : 'before starting with an empty database';
  return { undoAvailable: replaceWithUndo(next, reason, undo, now) };
}

/**
 * Remove every trace of Schola data from this device: records, the undo copy,
 * data left by earlier versions, and attached files. Cannot be undone.
 */
export async function eraseEverything(): Promise<void> {
  const s = getStorage();
  const doomed: string[] = [];
  const legacy = new Set<string>(Object.values(LEGACY_KEYS));
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k && (k.startsWith(NS) || legacy.has(k))) doomed.push(k);
  }
  commitRaw(new Map(doomed.map(k => [k, null])));
  reloadFromStorage();
  try { await clearAttachments(); } catch { /* no file storage on this device */ }
}
