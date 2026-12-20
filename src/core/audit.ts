import type { SignedInUser } from './auth';
import type { AuditEntry, ID } from './model';
import type { DataStore } from './store';
import { nowISO } from './ids';

export interface AuditInput {
  action: AuditEntry['action'];
  collection?: string;
  recordId?: ID;
  summary: string;
}

/**
 * Adds an entry to the audit trail. Never throws: a failure to record the
 * audit entry must not undo or hide the change it describes, so it is
 * reported through the returned boolean instead.
 */
export async function recordAudit(store: DataStore, user: SignedInUser | null, entry: AuditInput): Promise<boolean> {
  try {
    await store.collection('audit').insert({
      at: nowISO(),
      userId: user?.userId ?? null,
      userName: user?.displayName,
      ...entry,
    });
    return true;
  } catch {
    return false;
  }
}
