/** Plain-language text about offerings, money and errors for the registration screens. */
import { describeError, DomainError, StorageError, ValidationError } from '../../../core/errors';
import type { Cents, OrgProfile, Schedule } from '../../../core/model';
import { formatCents, formatPrice } from '../../../core/money';
import type { PublicOffering } from '../../../core/publicRegistration';
import { sessionDates, weekdayOf } from '../../../core/schedule';

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The weekdays an offering meets on (0 = Sunday). */
export function weekdaysOf(s: Schedule): number[] {
  switch (s.kind) {
    case 'tba': return [];
    case 'single': return [weekdayOf(s.date)];
    case 'weekly':
    case 'monthly': return [weekdayOf(s.firstDate)];
    case 'dates': return [...new Set(sessionDates(s).map(weekdayOf))].sort();
  }
}

/** "$85", "Free". */
export function priceText(cents: Cents): string {
  return cents === 0 ? 'Free' : formatPrice(cents);
}

/** "$85 ($70 for members)". */
export function feeText(o: { feeCents: Cents; memberFeeCents: Cents | null }, membershipLabel: string | null = 'members'): string {
  const base = priceText(o.feeCents);
  if (o.memberFeeCents === null || o.memberFeeCents === o.feeCents || membershipLabel === null) return base;
  return `${base} (${priceText(o.memberFeeCents)} for members)`;
}

export type Availability = 'open' | 'few' | 'waitlist' | 'full' | 'closed';

export function availabilityOf(o: PublicOffering): Availability {
  if (!o.window.canRegister) return 'closed';
  if (o.spotsLeft === null) return 'open';
  if (o.spotsLeft > 0) return o.spotsLeft <= 5 ? 'few' : 'open';
  return o.waitlistAvailable ? 'waitlist' : 'full';
}

/** One line about places: "4 places left", "Full – you can join the waitlist", "Closed: …". */
export function availabilityText(o: PublicOffering): string {
  switch (availabilityOf(o)) {
    case 'closed': return o.window.message;
    case 'waitlist': return 'Full. You can join the waitlist.';
    case 'full': return 'Full. No places left.';
    case 'few':
    case 'open':
      return o.spotsLeft === null ? 'Places available' : `${o.spotsLeft} ${o.spotsLeft === 1 ? 'place' : 'places'} left`;
  }
}

/** Who checks are made out to. */
export function payableTo(org: OrgProfile): string {
  return (org.checksPayableTo || org.name || '').trim();
}

/** Where registrations and checks are mailed. */
export function mailingAddress(org: OrgProfile): string {
  if (org.mailRegistrationsTo?.trim()) return org.mailRegistrationsTo.trim();
  // A name alone is not somewhere to mail a form to.
  if (!org.street?.trim()) return '';
  const cityLine = [org.city, [org.state, org.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [org.name, org.street, cityLine].filter(s => s && s.trim()).join(', ');
}

/** Sentences saying how to pay an amount due, from the school's settings. */
export function howToPay(org: OrgProfile, totalCents: Cents, code?: string): string[] {
  if (totalCents <= 0) return ['There is nothing to pay.'];
  const lines: string[] = [];
  const payee = payableTo(org);
  lines.push(payee
    ? `Please pay ${formatCents(totalCents)} by check payable to “${payee}”.`
    : `Please pay ${formatCents(totalCents)} by check.`);
  const address = mailingAddress(org);
  if (address) lines.push(`Mail it to: ${address}.`);
  if (code) lines.push(`Write your confirmation code ${code} on the check.`);
  return lines;
}

/** "Call 555-0100 or email office@example.org" from whatever the school has set. */
export function contactSentence(org: OrgProfile | null | undefined): string | null {
  if (!org) return null;
  const parts = [org.phone && `call ${org.phone}`, org.email && `email ${org.email}`].filter(Boolean);
  if (!parts.length) return null;
  const text = parts.join(' or ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Message for staff screens. Differs from describeError in one case: when
 * undoing a half-finished registration also failed, the store's own message
 * (which tells staff what to check) is shown instead of "Nothing was saved".
 */
export function staffErrorMessage(err: unknown): string {
  if (err instanceof StorageError && err.rollbackFailed) return err.message;
  return describeError(err);
}

/** Message for the public: rules and typing problems as given; anything else in plain words. */
export function publicErrorMessage(err: unknown, org?: OrgProfile | null): string {
  if (err instanceof DomainError || err instanceof ValidationError) return err.message;
  const contact = contactSentence(org);
  if (err instanceof StorageError && err.rollbackFailed) {
    return 'We could not finish your registration, and part of it may have been saved. '
      + `Please contact the office before trying again${contact ? `: ${contact.charAt(0).toLowerCase()}${contact.slice(1)}` : ''}.`;
  }
  return 'We could not save your registration because of a problem on our side. Nothing was registered. '
    + `Please try again in a few minutes${contact ? `, or ${contact.charAt(0).toLowerCase()}${contact.slice(1)}` : ''}.`;
}
