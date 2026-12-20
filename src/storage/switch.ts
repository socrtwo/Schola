/**
 * Moving the school's data from one storage mode to another.
 *
 * Placeholder. Owner: storage-browser agent. Keep these exported names and signatures.
 */
import { DomainError } from '../core/errors';
import type { DataStore, StorageConfig } from '../core/store';
import type { ProgressFn, TransferReport } from './backup';

/** Copies every collection and attachment from one open store to another, then verifies. */
export async function copyAll(_from: DataStore, _to: DataStore, _opts?: { onProgress?: ProgressFn }): Promise<TransferReport> {
  throw new DomainError('not-built', 'Switching storage is not built yet.');
}

/**
 * Creates and opens the target store, copies everything into it, verifies
 * counts and checksum, then saves the new StorageConfig. The current store is
 * never changed. The caller reloads the app afterwards.
 */
export async function switchStorage(_current: DataStore, _target: StorageConfig, _opts?: { onProgress?: ProgressFn }): Promise<TransferReport> {
  throw new DomainError('not-built', 'Switching storage is not built yet.');
}
