import { useCallback, useState } from 'react';

/**
 * A choice remembered on this device only (e.g. extra blank columns on
 * sign-in sheets, paper direction). Nothing here is school data: it is never
 * written to the store and is not part of backups.
 */
export function useDevicePreference<T>(key: string, initial: T, valid: (v: unknown) => v is T): [T, (next: T) => void] {
  const storageKey = `schola.pref.${key}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(storageKey) : null;
      if (raw === null) return initial;
      const parsed: unknown = JSON.parse(raw);
      return valid(parsed) ? parsed : initial;
    } catch {
      return initial;
    }
  });
  const update = useCallback((next: T) => {
    setValue(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Private browsing or full storage: the choice still applies until the page is closed.
    }
  }, [storageKey]);
  return [value, update];
}

export const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
export const isOrientation = (v: unknown): v is 'portrait' | 'landscape' => v === 'portrait' || v === 'landscape';
