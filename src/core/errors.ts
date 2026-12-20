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
    // Undo failed: something may have been saved, so the message must not say otherwise.
    if (err.rollbackFailed || err.code === 'verify-failed') return err.message;
    // The online mode's messages (offline, project paused, not installed) are written for people.
    if (err.key === 'supabase') return err.message;
    // 'not-ready' carries a specific reason (e.g. another Schola tab is holding the database).
    if (err.code === 'not-ready' && err.message) return err.message;
    if (err.code === 'unavailable' || err.code === 'not-ready') {
      return 'This device is not letting Schola store data (private browsing or blocked storage). Nothing was saved.';
    }
    return 'Nothing was saved: this device\'s storage is full or refused the change. ' +
      'Make a backup (Data & Backup), free up space, then try again.';
  }
  if (err instanceof ConflictError || err instanceof PermissionError || err instanceof ValidationError) return err.message;
  if (err instanceof NotFoundError) return 'That record no longer exists. It may have been deleted by someone else.';
  return err instanceof Error ? err.message : 'Something went wrong. Nothing was saved.';
}

/** The record does not exist (or the signed-in user may not see it). */
export class NotFoundError extends Error {
  readonly collection: string;
  readonly id: string;
  constructor(collection: string, id: string) {
    super(`No ${collection} record with id ${id}.`);
    this.name = 'NotFoundError';
    this.collection = collection;
    this.id = id;
  }
}

/**
 * Someone else changed the record since it was read. Nothing was saved;
 * reload the record and apply the change again.
 */
export class ConflictError extends Error {
  readonly collection: string;
  readonly id: string;
  readonly expectedVersion?: number;
  readonly actualVersion?: number;
  constructor(collection: string, id: string, expectedVersion?: number, actualVersion?: number) {
    super('Someone else changed this record while you were editing it. Nothing was saved; reload and try again.');
    this.name = 'ConflictError';
    this.collection = collection;
    this.id = id;
    this.expectedVersion = expectedVersion;
    this.actualVersion = actualVersion;
  }
}

/** The signed-in user's roles do not allow this. Nothing was saved. */
export class PermissionError extends Error {
  readonly permission?: string;
  constructor(message = 'Your account is not allowed to do that. Nothing was saved.', permission?: string) {
    super(message);
    this.name = 'PermissionError';
    this.permission = permission;
  }
}

/** Input failed validation; `fields` maps field names to messages safe to show. */
export class ValidationError extends Error {
  readonly fields: Record<string, string>;
  constructor(message: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = 'ValidationError';
    this.fields = fields;
  }
}
