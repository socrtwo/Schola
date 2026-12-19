/**
 * An operation was refused for a reason the person can act on (class is full,
 * already registered, duplicate payment...). `message` is safe to show as-is.
 */
export class DomainError extends Error {
  readonly code: string;
  readonly details?: unknown;
  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

/** The device refused to store data. Nothing was saved. */
export class StorageError extends Error {
  readonly code: 'unavailable' | 'write-failed' | 'verify-failed' | 'not-ready';
  readonly key?: string;
  /** True when undoing a half-finished save also failed (data may be inconsistent). */
  rollbackFailed = false;
  constructor(code: StorageError['code'], message: string, key?: string) {
    super(message);
    this.name = 'StorageError';
    this.code = code;
    this.key = key;
  }
}

/** Text suitable for showing to the person when any operation fails. */
export function describeError(err: unknown): string {
  if (err instanceof DomainError) return err.message;
  if (err instanceof StorageError) {
    if (err.code === 'unavailable' || err.code === 'not-ready') {
      return 'This device is not letting Schola store data (private browsing or blocked storage). Nothing was saved.';
    }
    return 'Nothing was saved: this device\'s storage is full or refused the change. ' +
      'Make a backup (Data & Backup), free up space, then try again.';
  }
  return err instanceof Error ? err.message : 'Something went wrong. Nothing was saved.';
}
