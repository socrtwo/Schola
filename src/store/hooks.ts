import { useSyncExternalStore } from 'react';
import { describeError } from '../domain/errors';
import type { Db } from '../domain/types';
import { getDb, getStatus, mutate, subscribe, type StoreStatus } from './db';

/** The current database. The component re-renders whenever any record changes, in this tab or another. */
export function useDb(): Db {
  return useSyncExternalStore(subscribe, getDb, getDb);
}

export function useStoreStatus(): StoreStatus {
  return useSyncExternalStore(subscribe, getStatus, getStatus);
}

export type Outcome<T> = { ok: true; value: T } | { ok: false; error: string; cause: unknown };

/**
 * Run a change and report honestly whether it was saved. Screens show their
 * "Saved" message only when `ok` is true; otherwise they show `error`.
 */
export function tryMutate<T>(fn: (db: Db) => T, opts?: { touch?: boolean }): Outcome<T> {
  try {
    return { ok: true, value: mutate(fn, opts) };
  } catch (cause) {
    return { ok: false, error: describeError(cause), cause };
  }
}
