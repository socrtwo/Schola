export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Persist a value. Returns false when the browser refused the write (storage
 * full, private-browsing restrictions, storage disabled) and announces the
 * failure so the UI can warn the operator instead of silently losing data.
 */
export function saveJSON<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    window.dispatchEvent(new Event('schola:storage-error'));
    return false;
  }
}

export function genId(prefix = ''): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}${Date.now().toString(36)}-${rand}`;
}

/** Today's date as YYYY-MM-DD in the device's local time zone (not UTC). */
export function localISODate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Round a dollar amount to whole cents, avoiding binary floating-point drift. */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}
