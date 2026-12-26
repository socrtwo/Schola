/**
 * Turns what Supabase reports (PostgREST, Auth and Storage errors, failed
 * network requests) into Schola's error classes with messages a non-technical
 * person can act on. Every StorageError made here has key 'supabase'.
 */
import {
  ConflictError, DomainError, NotFoundError, PermissionError, StorageError, ValidationError,
} from '../../core/errors';

import { OUTDATED_MESSAGE } from './schemaVersion';

export const ERROR_KEY = 'supabase';

export const OFFLINE_MESSAGE =
  'Schola cannot reach its Supabase database. Check the internet connection and try again. Nothing was saved.';

export const PAUSED_MESSAGE =
  'Schola cannot reach its Supabase database. Your Supabase project may be paused: free projects pause after about ' +
  'a week without use. Sign in at supabase.com, open the project and choose "Restore project" (it takes a few ' +
  'minutes), then try again. Nothing was saved.';

export const NOT_INSTALLED_MESSAGE =
  'The Supabase project does not have Schola\'s tables yet (or has an older version of them). Run the Schola SQL ' +
  'in the project\'s SQL editor as described in the Supabase setup guide, then try again.';

export const SIGNED_OUT_MESSAGE = 'Your sign-in has expired. Please sign in again. Nothing was saved.';

const DEFAULT_PERMISSION = new PermissionError().message;

/** The error part of a PostgREST / Supabase response. */
export interface SupabaseErrorLike {
  message?: string;
  details?: string | null;
  hint?: string | null;
  code?: string | null;
}

export interface ErrorContext {
  collection?: string;
  id?: string;
  /** Reads are never "nothing was saved"; writes are. */
  action: 'read' | 'write';
}

/** Messages raised by Schola's own SQL (guards and triggers) are written for people; others are not. */
function ownMessage(e: SupabaseErrorLike): string | null {
  const m = e.message ?? '';
  return /Nothing was saved\.|Nothing was changed|Please sign in first\.|Schola already has an administrator|invitation function/.test(m)
    ? m : null;
}

const INVALID_VALUE_CODES = new Set(['23514', '22P02', '22007', '22008', '22003', '23502', '22001', '22023', '22P05', '2201B']);
/** A column Schola asks for is not there: the tables are from before an update. */
const OUTDATED_CODES = new Set(['42703', 'PGRST204']);
const NOT_INSTALLED_CODES = new Set(['42P01', '42883', 'PGRST202', 'PGRST205', 'PGRST200']);

export function isNetworkFailure(status: number | undefined, e: SupabaseErrorLike | null | undefined): boolean {
  if (status === 0) return true;
  const m = e?.message ?? '';
  return /Failed to fetch|NetworkError|Load failed|fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT/i.test(m);
}

export function looksPaused(status: number | undefined, e: SupabaseErrorLike | null | undefined): boolean {
  if (status === 540) return true;
  const text = `${e?.message ?? ''} ${e?.hint ?? ''} ${e?.details ?? ''}`;
  if (/paused|project is not active|Project not specified|upstream connect error/i.test(text)) return true;
  return status === 502 || status === 503 || status === 504 || (status !== undefined && status >= 520 && status <= 530);
}

/** A PostgREST error (with the HTTP status) as a Schola error. */
export function toScholaError(e: SupabaseErrorLike | null | undefined, status: number | undefined, ctx: ErrorContext): Error {
  const code = e?.code ?? '';
  const saved = ctx.action === 'write' ? ' Nothing was saved.' : '';
  if (isNetworkFailure(status, e)) return new StorageError('unavailable', OFFLINE_MESSAGE, ERROR_KEY);
  if (looksPaused(status, e)) return new StorageError('unavailable', PAUSED_MESSAGE, ERROR_KEY);
  switch (code) {
    case 'SCH01': return new DomainError('last-admin', e?.message ?? 'Schola needs at least one active administrator.');
    case 'SCH03': return new DomainError('full', e?.message ?? 'This offering is full. Nothing was saved.');
    case 'SCH04': return new DomainError('already-enrolled', e?.message ?? 'This person already has a place in this offering. Nothing was saved.');
    case 'SCH05': return new DomainError('admin-exists', e?.message ?? 'Schola already has an administrator.');
    case 'SCH06': return new DomainError('code-unavailable', 'Could not make a new confirmation code. Please try again.');
    case '23505':
      return ctx.collection && ctx.id
        ? new ConflictError(ctx.collection, ctx.id)
        : new ValidationError(`That would make a duplicate record.${saved}`);
    case 'PGRST116':
      return new NotFoundError(ctx.collection ?? 'record', ctx.id ?? '');
    default:
      break;
  }
  if (code.startsWith('PGRST30') || status === 401 && code !== '42501') return new PermissionError(SIGNED_OUT_MESSAGE);
  if (code === '42501' || status === 403 || status === 401) return new PermissionError(ownMessage(e ?? {}) ?? DEFAULT_PERMISSION);
  if (OUTDATED_CODES.has(code)) return new StorageError('not-ready', OUTDATED_MESSAGE, ERROR_KEY);
  if (NOT_INSTALLED_CODES.has(code)) return new StorageError('not-ready', NOT_INSTALLED_MESSAGE, ERROR_KEY);
  if (INVALID_VALUE_CODES.has(code)) {
    return new ValidationError(`The database refused a value in this record (${e?.message ?? 'invalid value'}).${saved}`);
  }
  if (ownMessage(e ?? {})) return new DomainError('refused', ownMessage(e ?? {})!);
  const detail = e?.message ? ` (${e.message})` : '';
  return new StorageError(ctx.action === 'write' ? 'write-failed' : 'unavailable',
    `Supabase could not ${ctx.action === 'write' ? 'save this' : 'load the data'}${detail}.${saved}`, ERROR_KEY);
}

/** An exception thrown while talking to Supabase (not a returned error) as a Schola error. */
export function fromThrown(err: unknown, ctx: ErrorContext): Error {
  if (err instanceof DomainError || err instanceof StorageError || err instanceof PermissionError
      || err instanceof ValidationError || err instanceof ConflictError || err instanceof NotFoundError) return err;
  const message = err instanceof Error ? err.message : String(err);
  return toScholaError({ message, code: (err as { code?: string } | null)?.code ?? '' }, isNetworkFailure(undefined, { message }) ? 0 : undefined, ctx);
}
