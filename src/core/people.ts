/**
 * Identity rules for people. Never treat two people as the same person
 * because their names match: the name AND an email address or phone number
 * must match. Anything less is at most a "possible duplicate" for a person to
 * review (people.merge permission), never an automatic merge.
 */
import type { Person } from './model';
import { normalizeEmail, normalizeName, phoneDigits } from './text';

export function personName(p: Pick<Person, 'firstName' | 'lastName'>): string {
  return `${p.firstName} ${p.lastName}`.replace(/\s+/g, ' ').trim();
}

export function personSortKey(p: Pick<Person, 'firstName' | 'lastName'>): string {
  return `${normalizeName(p.lastName)}\u0000${normalizeName(p.firstName)}`;
}

/** Last 10 digits, when there are at least 7 digits; otherwise ''. */
export function phoneKey(phone: string | undefined): string {
  const d = phoneDigits(phone ?? '');
  return d.length >= 7 ? d.slice(-10) : '';
}

type Identity = Pick<Person, 'firstName' | 'lastName' | 'email' | 'phone'>;

export function sameName(a: Identity, b: Identity): boolean {
  return normalizeName(personName(a)) === normalizeName(personName(b)) && personName(a) !== '';
}

/** Same person: same name and the same email, or the same name and the same phone. */
export function samePerson(a: Identity, b: Identity): boolean {
  if (!sameName(a, b)) return false;
  const ea = normalizeEmail(a.email ?? '');
  const eb = normalizeEmail(b.email ?? '');
  if (ea && eb && ea === eb) return true;
  const pa = phoneKey(a.phone);
  const pb = phoneKey(b.phone);
  return !!pa && pa === pb;
}

/**
 * Worth a human look: same name with no matching contact detail, or a
 * matching email/phone with a different name.
 */
export function possibleDuplicate(a: Identity, b: Identity): boolean {
  if (samePerson(a, b)) return false;
  if (sameName(a, b)) return true;
  const ea = normalizeEmail(a.email ?? '');
  if (ea && ea === normalizeEmail(b.email ?? '')) return true;
  const pa = phoneKey(a.phone);
  return !!pa && pa === phoneKey(b.phone);
}
