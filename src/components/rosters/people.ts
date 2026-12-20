import { formatDate, formatPhone, fullName, isISODate, normalizeName, phoneDigits } from '../../domain/text';
import type { Student } from '../../domain/types';

/** Name to show for a directory record (never an empty string). */
export function personName(s: { firstName: string; lastName: string }): string {
  return fullName(s) || '(no name)';
}

/** "Alpha, Ann" — for paper lists that people scan by last name. */
export function lastFirst(s: { firstName: string; lastName: string }): string {
  const first = (s.firstName ?? '').trim();
  const last = (s.lastName ?? '').trim();
  return last && first ? `${last}, ${first}` : last || first;
}

/** Contact details that are actually on file, in a fixed order. Blank ones are left out. */
export function contactParts(s: Student): string[] {
  return [s.email.trim(), formatPhone(s.phone), (s.city ?? '').trim()].filter(Boolean);
}

/**
 * A second detail to put next to a name wherever a person is being chosen, so
 * two people who share a name cannot be confused. Never empty.
 */
export function secondDetail(s: Student): string {
  const contact = contactParts(s);
  if (contact.length > 0) return contact.join(' · ');
  if (s.dob) return `born ${formatDate(s.dob)}`;
  return `no contact details on file; added ${dateOnly(s.createdAt)}`;
}

/** True when every word typed is found in the person's name, email, phone or city. */
export function matchesPerson(s: Student, query: string): boolean {
  const words = normalizeName(query).split(' ').filter(Boolean);
  if (words.length === 0) return false;
  const text = normalizeName([fullName(s), s.email, formatPhone(s.phone), s.city ?? ''].join(' '));
  const digits = phoneDigits(s.phone);
  return words.every(word => {
    if (text.includes(word)) return true;
    // "5550101" or "555-0101" typed without the punctuation the record has.
    const typed = word.replace(/[\s().+-]/g, '');
    return /^\d{3,}$/.test(typed) && digits.includes(typed);
  });
}

/**
 * People are identified by id, never by name. When two people on the same
 * list share a name, this gives each of them a detail that tells them apart.
 * Only people whose name is shared get an entry.
 *
 * `prefer: 'place'` is for paper that is passed around a class: it uses the
 * city when that is enough, before falling back to email or phone.
 */
export function distinguishingDetails(students: Student[], prefer: 'contact' | 'place' = 'contact'): Map<string, string> {
  const groups = new Map<string, Student[]>();
  for (const s of students) {
    const key = normalizeName(fullName(s));
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const email = (s: Student) => s.email.trim().toLowerCase();
  const phone = (s: Student) => formatPhone(s.phone);
  const city = (s: Student) => (s.city ?? '').trim();
  const fields = prefer === 'place' ? [city, email, phone] : [email, phone, city];

  const details = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // Best case: one kind of detail that everybody has and that differs for each of them.
    const telling = fields.find(f => {
      const values = group.map(f);
      return values.every(Boolean) && new Set(values).size === values.length;
    });
    const texts = group.map(s => (telling ? telling(s) : fields.map(f => f(s)).find(Boolean) ?? ''));
    group.forEach((s, i) => {
      const unique = texts[i] !== '' && texts.filter(t => t === texts[i]).length === 1;
      const text = unique ? texts[i] : [texts[i], `record ${i + 1} of ${group.length}`].filter(Boolean).join(', ');
      details.set(s.id, text);
    });
  }
  return details;
}

/** "Tuesday, Sep 2, 2025". Returns '' when the text is not a real date. */
export function longDate(iso: string): string {
  if (!isISODate(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
}

/** Weekday name of an ISO date ("Tuesday"), or '' when it is not a real date. */
export function weekdayOf(iso: string): string {
  if (!isISODate(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long' });
}

/** Date and time something was saved: "Sep 2, 2025, 3:14 PM". */
export function savedAt(ms: number): string {
  return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** "Sep 2, 2025" for a time stamp. */
export function dateOnly(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Turn a title into something every operating system accepts as a file name. */
export function fileSlug(text: string, fallback: string): string {
  const slug = text.replace(/[\\/:*?"<>|]+/g, ' ').trim().replace(/[\s.]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return slug || fallback;
}
