/**
 * Import of data saved by Schola 1.x in this browser (localStorage keys
 * schola:registrations, schola:attendance, schola:check-batches, schola:contacts,
 * schola:reminder-log, schola:offering-overrides, ...). The 1.x data is never changed.
 *
 * Placeholder. Owner: storage-browser agent. Keep these exported names and signatures.
 */
import { DomainError } from '../core/errors';
import type { DataStore } from '../core/store';

export interface LegacyImportReport {
  people: number;
  registrations: number;
  enrollments: number;
  payments: number;
  attendance: number;
  batches: number;
  /** Plain-language notes on anything that could not be brought over. */
  warnings: string[];
}

export function hasLegacyV1Data(): boolean {
  return false;
}

export async function importLegacyV1(_store: DataStore): Promise<LegacyImportReport> {
  throw new DomainError('not-built', 'Importing Schola 1.x data is not built yet.');
}
