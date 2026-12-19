import { StorageError } from '../domain/errors';

/**
 * Thin, defensive layer over localStorage.
 *
 * localStorage can fail in several ordinary situations (storage full, private
 * browsing, storage disabled by policy). Every write here is verified by
 * reading it back, and a multi-key commit is all-or-nothing: if any key fails,
 * the keys already written are put back the way they were.
 */

export const NS = 'schola.v2:';

let override: Storage | null = null;

/** Tests substitute their own Storage (for example one that runs out of space). */
export function setStorageForTests(s: Storage | null): void {
  override = s;
}

export function getStorage(): Storage {
  if (override) return override;
  try {
    const s = globalThis.localStorage;
    if (!s) throw new Error('no localStorage');
    return s;
  } catch {
    throw new StorageError('unavailable', 'Storage is not available on this device.');
  }
}

/** Read a key. Returns null when missing. Throws StorageError('unavailable') if storage is blocked. */
export function readRaw(key: string): string | null {
  const s = getStorage();
  try {
    return s.getItem(key);
  } catch {
    throw new StorageError('unavailable', 'Storage could not be read on this device.', key);
  }
}

/** True when storage can be read and written right now. */
export function storageWorks(): boolean {
  try {
    const s = getStorage();
    const probe = `${NS}probe`;
    s.setItem(probe, '1');
    const ok = s.getItem(probe) === '1';
    s.removeItem(probe);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Write several keys as one unit (a null value removes the key).
 * Either every key ends up with its new value, or none does and a
 * StorageError is thrown.
 */
export function commitRaw(changes: Map<string, string | null>): void {
  const s = getStorage();
  const previous = new Map<string, string | null>();
  const touched: string[] = [];
  try {
    for (const [key, value] of changes) {
      previous.set(key, s.getItem(key));
      touched.push(key);
      if (value === null) s.removeItem(key);
      else s.setItem(key, value);
      if (s.getItem(key) !== value) {
        throw new StorageError('verify-failed', 'A saved value did not read back correctly.', key);
      }
    }
  } catch (cause) {
    const err = cause instanceof StorageError
      ? cause
      : new StorageError('write-failed', 'The device refused to store the change.', touched[touched.length - 1]);
    // Undo, newest first. Restoring an old value normally cannot fail (it fit before).
    for (const key of touched.reverse()) {
      const old = previous.get(key) ?? null;
      try {
        if (old === null) s.removeItem(key);
        else if (s.getItem(key) !== old) s.setItem(key, old);
        if (s.getItem(key) !== old) err.rollbackFailed = true;
      } catch {
        err.rollbackFailed = true;
      }
    }
    throw err;
  }
}

/** Approximate bytes used by every key in storage (UTF-16, two bytes per character). */
export function storageBytesUsed(prefix = ''): number {
  try {
    const s = getStorage();
    let chars = 0;
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k === null || !k.startsWith(prefix)) continue;
      chars += k.length + (s.getItem(k)?.length ?? 0);
    }
    return chars * 2;
  } catch {
    return 0;
  }
}
