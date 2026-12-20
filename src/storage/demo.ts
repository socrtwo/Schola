/**
 * Fictional demonstration data (no real people).
 *
 * Placeholder. Owner: storage-browser agent. Keep these exported names and signatures.
 */
import type { BackupCollections } from '../core/backup';
import { DomainError } from '../core/errors';
import type { DataStore } from '../core/store';

export function buildDemoData(): BackupCollections {
  return {};
}

/** Loads the demonstration data into a store that has no offerings or people yet. */
export async function loadDemoData(_store: DataStore): Promise<void> {
  throw new DomainError('not-built', 'Demonstration data is not built yet.');
}
