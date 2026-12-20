/**
 * Moving the school's data from one storage mode to another.
 *
 * The current store is only read, never changed. The new store is filled,
 * read back and checked (record counts, checksum, attached files); only then
 * is the new choice saved. The caller reloads the app afterwards.
 */
import { recordAudit } from '../core/audit';
import type { SignedInUser } from '../core/auth';
import { DomainError } from '../core/errors';
import { COLLECTIONS } from '../core/model';
import type { DataStore, StorageConfig } from '../core/store';
import {
  createBackup, replaceAndVerify, type ProgressFn, type TransferReport,
} from './backup';
import { loadConnector, loadStorageConfig, saveStorageConfig, type ConnectorModule } from './registry';

/** Copies every collection and attachment from one open store to another, then verifies. */
export async function copyAll(from: DataStore, to: DataStore, opts: { onProgress?: ProgressFn } = {}): Promise<TransferReport> {
  const onProgress = opts.onProgress;
  onProgress?.(`Reading everything from ${from.label}…`);
  const snapshot = await createBackup(from);
  const attachments = snapshot.attachments ?? [];
  if (attachments.length && !to.blobs) {
    throw new DomainError('no-attachments',
      `The new storage cannot keep attached files, and there ${attachments.length === 1 ? 'is 1' : `are ${attachments.length}`}. Nothing was copied.`);
  }
  onProgress?.(`Copying into ${to.label}…`);
  return replaceAndVerify(to, { collections: snapshot.collections, attachments }, null, onProgress);
}

/** Number of records of any kind in a store. */
export async function countAllRecords(store: DataStore): Promise<number> {
  let total = 0;
  for (const name of COLLECTIONS) total += await store.collection(name).count();
  if (store.blobs) total += (await store.blobs.keys()).length;
  return total;
}

export interface SwitchOptions {
  onProgress?: ProgressFn;
  /** Replace any Schola data already in the target. Without it, a target that holds data is refused. */
  replaceExisting?: boolean;
  /** Who is switching (for the audit trail written into the new store). */
  user?: SignedInUser | null;
  /** For tests: use this connector instead of loading one for the target kind. */
  connector?: ConnectorModule;
}

function sameDestination(current: DataStore, target: StorageConfig): boolean {
  if (current.kind !== target.kind) return false;
  if (target.kind === 'supabase') {
    const saved = loadStorageConfig();
    return !!saved?.supabase && saved.supabase.url.replace(/\/+$/, '') === target.supabase?.url.replace(/\/+$/, '');
  }
  return true;
}

/**
 * Creates and opens the target store, copies everything into it, verifies
 * counts and checksum, then saves the new StorageConfig. The current store is
 * never changed. The caller reloads the app afterwards.
 */
export async function switchStorage(current: DataStore, target: StorageConfig, opts: SwitchOptions = {}): Promise<TransferReport> {
  const { onProgress } = opts;
  if (sameDestination(current, target)) {
    throw new DomainError('same-storage', 'Schola is already keeping its data there. Nothing was changed.');
  }
  const connector = opts.connector ?? await loadConnector(target.kind);
  if (!connector.available()) {
    throw new DomainError('not-available', `"${connector.title}" cannot be used on this device. Nothing was changed.`);
  }
  if (connector.testConnection) {
    onProgress?.('Checking the connection…');
    const test = await connector.testConnection(target);
    if (!test.ok) throw new DomainError('connection-failed', `${test.message} Nothing was changed.`);
  }

  onProgress?.('Opening the new storage…');
  const store = connector.createStore(target);
  await store.open();
  try {
    const existing = await countAllRecords(store);
    if (existing > 0 && !opts.replaceExisting) {
      throw new DomainError('target-has-data',
        `The storage you chose already holds Schola data (${existing} record${existing === 1 ? '' : 's'}). ` +
        'To protect it, nothing was copied and nothing was changed. ' +
        'If you are sure that data can be replaced, choose to replace it and try again.');
    }

    let report: TransferReport;
    try {
      report = await copyAll(current, store, { onProgress });
    } catch (err) {
      // Leave a new, empty storage empty again so a later attempt is not refused.
      if (existing === 0) await emptyQuietly(store);
      throw err;
    }

    await recordAudit(store, opts.user ?? null, {
      action: 'switch-storage',
      summary: `Data moved here from "${current.label}" to "${store.label}" and checked: ${totalOf(report)} records, ${report.attachments} attached files.`,
    });

    onProgress?.('Saving the new choice on this device…');
    const saved = saveStorageConfig({ ...target, chosenAt: new Date().toISOString() });
    if (!saved) {
      if (existing === 0) await emptyQuietly(store);
      throw new DomainError('choice-not-saved',
        'Your data was copied and checked, but this device refused to remember the new choice, so Schola will keep using the current storage. ' +
        'Free up some space on this device (or allow this site to store data), then try again.');
    }
    onProgress?.('Done. Everything was copied and checked.');
    return report;
  } finally {
    try { await store.close(); } catch { /* closing is best effort */ }
  }
}

function totalOf(report: TransferReport): number {
  return Object.values(report.counts).reduce<number>((a, b) => a + (b ?? 0), 0);
}

async function emptyQuietly(store: DataStore): Promise<void> {
  try {
    const work = async (s: DataStore) => {
      for (const name of [...COLLECTIONS].reverse()) await s.collection(name).clear();
      if (s.blobs) for (const key of await s.blobs.keys()) await s.blobs.remove(key);
    };
    if (store.transaction) await store.transaction(work);
    else await work(store);
  } catch { /* the copy already failed; this is only tidying up */ }
}
