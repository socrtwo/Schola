/**
 * Writing, reading and restoring Schola backup files (format in src/core/backup.ts).
 *
 * Placeholder. Owner: storage-browser agent. Keep these exported names and signatures.
 */
import type { BackupFile } from '../core/backup';
import { DomainError } from '../core/errors';
import type { CollectionName } from '../core/model';
import type { DataStore } from '../core/store';

export interface TransferReport {
  counts: Partial<Record<CollectionName, number>>;
  checksum: string;
  attachments: number;
}

export type ProgressFn = (message: string) => void;

/** Reads every collection (and attachment) into a backup file. */
export async function createBackup(_store: DataStore, _opts?: { appVersion?: string }): Promise<BackupFile> {
  throw new DomainError('not-built', 'Backups are not built yet.');
}

/** Parses and checks a backup file's text. Throws ValidationError with a plain-language reason. */
export function parseBackup(_text: string): BackupFile {
  throw new DomainError('not-built', 'Backups are not built yet.');
}

/**
 * Replaces all data in `store` with the backup's, then reads it back and
 * checks counts and checksum. Throws (with nothing claimed as saved) on any mismatch.
 */
export async function restoreBackup(_store: DataStore, _file: BackupFile, _opts?: { onProgress?: ProgressFn }): Promise<TransferReport> {
  throw new DomainError('not-built', 'Backups are not built yet.');
}

/** e.g. "schola-backup-2026-12-20.json". */
export function backupFileName(date: Date = new Date()): string {
  const d = date.toISOString().slice(0, 10);
  return `schola-backup-${d}.json`;
}
