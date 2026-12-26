/** Helpers shared by the People, Payments, Batches and Expenses screens. */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { CustomFieldDef, MemberStatus, Person, Settings } from '../../../core/model';
import { directoryRules } from '../../../core/directory';
import { personName as corePersonName } from '../../../core/people';
import { formatDate, formatPhone, normalizeName, phoneDigits } from '../../../core/text';

export const MEMBER_STATUS_LABELS: Record<MemberStatus, string> = {
  member: 'Member',
  'non-member': 'Not a member',
  honorary: 'Honorary member',
  prospect: 'Prospective member',
};

/** Name to show for a person (never an empty string). */
export function personName(p: Pick<Person, 'firstName' | 'lastName'> | null | undefined): string {
  if (!p) return 'Unknown person';
  return corePersonName(p) || '(no name)';
}

/** Building and unit matter: the school has a list of buildings, or this person has one of them. */
export const livesInside = (settings: Settings | null | undefined, p?: Pick<Person, 'building' | 'unit'> | null): boolean => {
  const d = directoryRules(settings);
  return d.enabled || d.buildings.length > 0 || !!(p && homeInside(p));
};

/** "Oak House 111": where someone lives inside the community. */
export const homeInside = (p: Pick<Person, 'building' | 'unit'>): string => [p.building, p.unit].map(x => x?.trim()).filter(Boolean).join(' ');

/**
 * A second detail beside a name, so two people who share a name can be told
 * apart. Contact details and the birth date only when the viewer may see them;
 * `showEmail` is for viewers who may see email addresses and nothing else of these.
 */
export function personDetail(p: Person, showContact: boolean, showEmail = showContact): string {
  if (showContact || showEmail) {
    const phone = p.phone || p.cellPhone;
    const parts = [p.studentNumber, ...(showContact ? [homeInside(p), p.email, phone ? formatPhone(phone) : '', p.city] : [p.email])].filter(Boolean);
    if (parts.length > 0) return parts.join(' · ');
  }
  if (showContact && p.birthDate) return `born ${formatDate(p.birthDate)}`;
  if (p.studentNumber) return `student ID ${p.studentNumber}`;
  return `added ${formatDate(p.createdAt.slice(0, 10))}`;
}

/**
 * True when every word typed is found in the person's name or student ID, or
 * (for viewers who may see contact details) their email, building and unit, or
 * the digits of a phone number. `withEmail` is for
 * viewers who may see email addresses but not phone numbers.
 */
export function matchesPerson(p: Person, query: string, withContact: boolean, withEmail = withContact): boolean {
  const words = normalizeName(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const text = normalizeName([p.firstName, p.lastName, p.studentNumber ?? '', withContact || withEmail ? p.email ?? '' : '', withContact ? homeInside(p) : ''].join(' '));
  const digits = withContact ? `${phoneDigits(p.phone ?? '')} ${phoneDigits(p.cellPhone ?? '')}` : '';
  return words.every(word => {
    if (text.includes(word)) return true;
    const typed = word.replace(/\D/g, '');
    return withContact && typed.length >= 3 && typed.length === word.replace(/[\s().+-]/g, '').length && digits.includes(typed);
  });
}

/** Sort people by last name, then first name. */
export function byName(a: Pick<Person, 'firstName' | 'lastName'>, b: Pick<Person, 'firstName' | 'lastName'>): number {
  return normalizeName(a.lastName).localeCompare(normalizeName(b.lastName))
    || normalizeName(a.firstName).localeCompare(normalizeName(b.firstName));
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Custom fields for one kind of record that this viewer may see, in order. */
export function visibleCustomFields(settings: Settings | null, entity: CustomFieldDef['entity'], showSensitive: boolean): CustomFieldDef[] {
  return (settings?.customFields ?? [])
    .filter(f => f.entity === entity && (showSensitive || !f.sensitive))
    .sort((a, b) => a.order - b.order);
}

/** "Sep 2, 2026, 3:14 PM" for a time stamp. */
export function formatDateTime(ts: string | null | undefined): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/**
 * After a form fails validation, move the keyboard to the first field marked
 * invalid. Attach the ref to the <form>; call the function after setting errors.
 */
export function useFocusFirstInvalid(): [RefObject<HTMLFormElement>, () => void] {
  const ref = useRef<HTMLFormElement>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (tick > 0) ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [tick]);
  return [ref, useCallback(() => setTick(t => t + 1), [])];
}
