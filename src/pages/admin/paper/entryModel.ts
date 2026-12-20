/**
 * Pure helpers for staff entry of paper, phone and door registrations:
 * finding people, warning about possible duplicates, and turning typed
 * offering numbers into offerings.
 */
import type { ID, Offering, Person } from '../../../core/model';
import { personName, phoneKey, possibleDuplicate, samePerson } from '../../../core/people';
import { compareOfferingNumbers } from '../../../core/registration';
import { normalizeEmail, phoneDigits } from '../../../core/text';

/** People whose name, email or phone contain every typed word (best matches first). */
export function searchPeople(people: readonly Person[], text: string, limit = 8): Person[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits = people.filter(p => {
    if (p.mergedIntoId) return false;
    const digits = phoneDigits(p.phone ?? '');
    const hay = `${personName(p)} ${p.email ?? ''}`.toLowerCase();
    return words.every(w => hay.includes(w) || (/\d/.test(w) && phoneDigits(w).length >= 3 && digits.includes(phoneDigits(w))));
  });
  return hits
    .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName))
    .slice(0, limit);
}

export interface Candidate {
  person: Person;
  /** 'same' = samePerson() matches: same name and same email or phone. */
  kind: 'same' | 'possible';
  /** Plain words: what matches and what does not. */
  why: string;
}

type Typed = Pick<Person, 'firstName' | 'lastName' | 'email' | 'phone'>;

function why(p: Person, typed: Typed): string {
  const sameName = personName(p).toLowerCase() === personName(typed).toLowerCase();
  const email = !!typed.email && normalizeEmail(p.email ?? '') === normalizeEmail(typed.email);
  const phone = !!phoneKey(typed.phone) && phoneKey(p.phone) === phoneKey(typed.phone);
  const parts: string[] = [];
  parts.push(sameName ? 'same name' : 'different name');
  if (email) parts.push('same email');
  if (phone) parts.push('same phone');
  if (sameName && !email && !phone) parts.push('no matching email or phone');
  return parts.join(', ');
}

/**
 * People already on file who may be the person being typed in. Never used
 * to attach anyone automatically: staff choose.
 */
export function personCandidates(people: readonly Person[], typed: Typed, limit = 6): Candidate[] {
  const hasName = typed.firstName.trim() !== '' && typed.lastName.trim() !== '';
  const hasContact = !!(typed.email?.trim() || phoneKey(typed.phone));
  if (!hasName && !hasContact) return [];
  const out: Candidate[] = [];
  for (const p of people) {
    if (p.mergedIntoId) continue;
    if (samePerson(p, typed)) out.push({ person: p, kind: 'same', why: why(p, typed) });
    else if (possibleDuplicate(p, typed)) out.push({ person: p, kind: 'possible', why: why(p, typed) });
  }
  return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'same' ? -1 : 1)).slice(0, limit);
}

export interface ParsedNumbers {
  offerings: Offering[];
  /** Plain messages about numbers that could not be used. */
  problems: string[];
}

/**
 * "101, 105 230" → the offerings with those numbers. Within one term when
 * `termId` is given; across all terms otherwise (a number used in two terms
 * is then reported as ambiguous). Archived offerings are left out.
 */
export function parseOfferingNumbers(text: string, offerings: readonly Offering[], termId: ID | null): ParsedNumbers {
  const tokens = [...new Set(text.split(/[\s,;]+/).map(t => t.trim()).filter(Boolean))];
  const pool = offerings.filter(o => o.status !== 'archived' && (termId === null || o.termId === termId));
  const found: Offering[] = [];
  const problems: string[] = [];
  for (const t of tokens) {
    const matches = pool.filter(o => o.number.trim().toLowerCase() === t.toLowerCase());
    if (matches.length === 0) problems.push(`There is no offering numbered ${t}${termId ? ' in this term' : ''}.`);
    else if (matches.length > 1) problems.push(`More than one offering is numbered ${t}. Choose the term first.`);
    else if (!found.includes(matches[0])) found.push(matches[0]);
  }
  return { offerings: found, problems };
}

/** Offerings staff can pick from a list, in number order. */
export function pickableOfferings(offerings: readonly Offering[], termId: ID | null): Offering[] {
  return offerings
    .filter(o => o.status === 'published' && (termId === null || o.termId === termId))
    .sort((a, b) => compareOfferingNumbers(a.number, b.number));
}
