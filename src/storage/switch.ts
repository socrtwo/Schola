/**
 * Moving the school's data from one storage mode to another.
 *
 * The current store is only read, never changed. The new store is filled,
 * read back and checked (record counts, checksum, attached files); only then
 * is the new choice saved. The caller reloads the app afterwards.
 *
 * Where the new place checks every request against the signed-in person
 * (Supabase), an administrator signs in there first (SwitchOptions.prepareTarget),
 * and the staff accounts are not copied: that place keeps its own
 * (see collectionsLeftAlone in ./backup).
 */
import { recordAudit } from '../core/audit';
import type { AuthProvider, SignedInUser } from '../core/auth';
import { DomainError } from '../core/errors';
import { COLLECTIONS, type CollectionName } from '../core/model';
import { can } from '../core/roles';
import type { DataStore, StorageConfig } from '../core/store';
import {
  collectionsLeftAlone, createBackup, replaceAndVerify, type ProgressFn, type TransferReport,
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

/** Number of records of any kind in a store (leaving out the collections in `skip`). */
export async function countAllRecords(store: DataStore, skip: readonly CollectionName[] = []): Promise<number> {
  let total = 0;
  for (const name of COLLECTIONS) if (!skip.includes(name)) total += await store.collection(name).count();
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
  /**
   * Where the new place checks every request against the signed-in person
   * (its sign-in provider is `enforced`): called after it is opened and before
   * anything is read or written there, to sign in as an administrator (or create
   * the first administrator). Nothing here keeps the password. Without it, or if
   * nobody who may manage storage is signed in afterwards, nothing is copied.
   */
  prepareTarget?: (store: DataStore, auth: AuthProvider) => Promise<void>;
}

export const TARGET_SIGN_IN_MESSAGE =
  'The new place checks who is signed in. Sign in there with an administrator account, then try again. Nothing was changed.';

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
  let targetAuth: AuthProvider | null = null;
  let keepSignIn = false;
  try {
    let auditUser = opts.user ?? null;
    const auth = connector.createAuth(target, store);
    if (auth.enforced) {
      targetAuth = auth;
      onProgress?.('Signing in to the new storage…');
      if (opts.prepareTarget) await opts.prepareTarget(store, auth);
      const there = auth.current();
      if (!there || !can(there.roles, 'storage.manage')) throw new DomainError('target-sign-in', TARGET_SIGN_IN_MESSAGE);
      // The audit entry is written there by the person signed in there.
      auditUser = there;
    }
    const skip = collectionsLeftAlone(store);
    const existing = await countAllRecords(store, skip);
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

    const notCopied = report.skipped?.length
      ? ` Not copied (this place keeps its own): ${report.skipped.join(', ')}.`
      : '';
    await recordAudit(store, auditUser, {
      action: 'switch-storage',
      summary: `Data moved here from "${current.label}" to "${store.label}" and checked: ${totalOf(report)} records, ${report.attachments} attached files.${notCopied}`,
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
    keepSignIn = true; // Schola restarts there, signed in
    return report;
  } finally {
    // After a failure (even one part way through signing in), do not leave this
    // device signed in to a place it is not using.
    if (targetAuth && !keepSignIn && targetAuth.current()) {
      try { await targetAuth.signOut(); } catch { /* best effort */ }
    }
    try { await store.close(); } catch { /* closing is best effort */ }
  }
}

function totalOf(report: TransferReport): number {
  return Object.values(report.counts).reduce<number>((a, b) => a + (b ?? 0), 0);
}

async function emptyQuietly(store: DataStore): Promise<void> {
  const skip = collectionsLeftAlone(store);
  try {
    const work = async (s: DataStore) => {
      for (const name of [...COLLECTIONS].reverse()) if (!skip.includes(name)) await s.collection(name).clear();
      if (s.blobs) for (const key of await s.blobs.keys()) await s.blobs.remove(key);
    };
    if (store.transaction) await store.transaction(work);
    else await work(store);
  } catch { /* the copy already failed; this is only tidying up */ }
}
