/** Small, dependency-free helpers for names, contact details, dates and ids. */

/** Collapse whitespace and case so "  Pat   SMITH " and "pat smith" compare equal. */
export function normalizeName(name: string): string {
  return String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function fullName(p: { firstName: string; lastName: string }): string {
  return `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim().replace(/\s+/g, ' ');
}

/** "Smith, Pat" style key for sorting by last name, then first. */
export function sortKey(p: { firstName: string; lastName: string }): string {
  return `${normalizeName(p.lastName)}\u0000${normalizeName(p.firstName)}`;
}

/** Split "Mary Ann Smith" into first "Mary Ann" and last "Smith". Best effort only. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const clean = String(name ?? '').trim().replace(/\s+/g, ' ');
  const cut = clean.lastIndexOf(' ');
  if (cut < 0) return { firstName: clean, lastName: '' };
  return { firstName: clean.slice(0, cut), lastName: clean.slice(cut + 1) };
}

export function normalizeEmail(email: string): string {
  return String(email ?? '').trim().toLowerCase();
}

/** Digits only, dropping a leading US country code, so formats compare equal. */
export function phoneDigits(phone: string): string {
  const d = String(phone ?? '').replace(/\D/g, '');
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
}

/** "(555) 555-0101" for ten digits; otherwise the text as typed. */
export function formatPhone(phone: string): string {
  const d = phoneDigits(phone);
  if (d.length !== 10) return String(phone ?? '').trim();
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email ?? '').trim());
}

/** Today's date as YYYY-MM-DD in the device's local time zone (not UTC). */
export function localISODate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** True for a well-formed YYYY-MM-DD string naming a real calendar day. */
export function isISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  return isRealDate(y, m, d);
}

/** True when year/month/day name a real calendar date (rejects Feb 30 etc.). */
export function isRealDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  const dt = new Date(year, month - 1, day);
  return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day;
}

/** Format an ISO date for people: "Sep 2, 2025". Returns the input if it is not a date. */
export function formatDate(iso: string | undefined): string {
  if (!iso || !isISODate(iso)) return iso ?? '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

let idCounter = 0;

/**
 * Generate a unique id such as "stu-m4k2x9-8f3a1c2e". Uses the platform's
 * cryptographic random source; the counter guards against two ids created in
 * the same millisecond on a platform without one.
 */
export function genId(prefix = ''): string {
  let rand = '';
  const c: Crypto | undefined = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c?.getRandomValues) {
    const buf = new Uint8Array(6);
    c.getRandomValues(buf);
    rand = Array.from(buf, b => b.toString(16).padStart(2, '0')).join('');
  } else {
    rand = Math.random().toString(16).slice(2, 14).padEnd(12, '0');
  }
  idCounter = (idCounter + 1) % 1296;
  return `${prefix}${Date.now().toString(36)}-${rand}${idCounter.toString(36).padStart(2, '0')}`;
}

/** Something every operating system accepts as a file name. */
export function fileSlug(text: string, fallback = 'export'): string {
  const slug = text.replace(/[\\/:*?"<>|#%&{}$!'@+`=]+/g, ' ').trim().replace(/[\s.]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return slug.slice(0, 80) || fallback;
}
