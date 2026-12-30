/**
 * Whether an offering can be registered for on a given day.
 *
 * Order of precedence for the closing date:
 *  1. the offering's own registrationCloses (a date, or null = no deadline);
 *  2. Settings.registration.deadlineMode:
 *     'none' -> no deadline; 'term' -> the term's registrationCloses (null = none);
 *     'per-offering' -> daysBeforeFirstSession days before the first meeting.
 * After the closing date, registration stays open as "late" (with the late fee)
 * when allowLateRegistration is on. Registration always ends after the last
 * meeting. Capacity is checked separately (src/core/enrollment rules).
 */
import type { Cents, ID, ISODate, Offering, Schedule, Settings, Term } from './model';
import { addDays, firstSessionDate, formatShortDate, lastSessionDate, noMeetings } from './schedule';

export type WindowStatus = 'not-offered' | 'not-yet-open' | 'open' | 'late' | 'closed' | 'ended';

export interface RegistrationWindow {
  status: WindowStatus;
  /** true for 'open' and 'late'. */
  canRegister: boolean;
  opensOn: ISODate | null;
  closesOn: ISODate | null;
  lateFeeCents: Cents;
  /** Plain-language explanation for the registration screens. */
  message: string;
}

export function closingDate(offering: Offering, term: Term | null, settings: Settings): ISODate | null {
  if (offering.registrationCloses !== undefined) return offering.registrationCloses;
  const rules = settings.registration;
  switch (rules.deadlineMode) {
    case 'none':
      return null;
    case 'term':
      return term?.registrationCloses ?? null;
    case 'per-offering': {
      const first = firstSessionDate(offering.schedule);
      return first ? addDays(first, -Math.max(0, rules.daysBeforeFirstSession)) : null;
    }
  }
}

export function registrationWindow(
  offering: Offering, term: Term | null, settings: Settings, today: ISODate,
): RegistrationWindow {
  const opensOn = term?.registrationOpens ?? null;
  const closesOn = closingDate(offering, term, settings);
  const base = { opensOn, closesOn, lateFeeCents: 0 };
  if (offering.status !== 'published') {
    return { ...base, status: 'not-offered', canRegister: false, message: offering.status === 'cancelled' ? 'This offering has been cancelled.' : 'This offering is not open for registration.' };
  }
  const last = lastSessionDate(offering.schedule);
  if (last && today > last) {
    return { ...base, status: 'ended', canRegister: false, message: 'This offering has already taken place.' };
  }
  if (opensOn && today < opensOn) {
    return { ...base, status: 'not-yet-open', canRegister: false, message: `Registration opens ${formatShortDate(opensOn)}.` };
  }
  if (closesOn && today > closesOn) {
    if (settings.registration.allowLateRegistration) {
      const fee = settings.registration.lateFeeCents;
      return {
        ...base, status: 'late', canRegister: true, lateFeeCents: fee,
        message: `The registration deadline was ${formatShortDate(closesOn)}. Late registration is still accepted${fee ? ' with a late fee' : ''}.`,
      };
    }
    return { ...base, status: 'closed', canRegister: false, message: `Registration closed on ${formatShortDate(closesOn)}.` };
  }
  return {
    ...base, status: 'open', canRegister: true,
    message: closesOn ? `Register by ${formatShortDate(closesOn)}.` : 'Registration is open.',
  };
}

/**
 * What the website lists: nothing that is over. A textbook has no last meeting,
 * so it goes when registration closes, or where late registration is allowed,
 * when nothing else of its term is listed any more.
 */
export function listedForVisitors<T extends { schedule: Schedule; termId: ID | null; window: Pick<RegistrationWindow, 'status'> }>(offerings: readonly T[]): T[] {
  const current = offerings.filter(o => o.window.status !== 'ended' && o.window.status !== 'not-offered');
  const terms = new Set(current.filter(o => !noMeetings(o.schedule)).map(o => o.termId));
  return current.filter(o => !noMeetings(o.schedule) || (o.window.status === 'late' ? terms.has(o.termId) : o.window.status !== 'closed'));
}
