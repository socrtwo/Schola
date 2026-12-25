/**
 * The booking grid: presenters and dates being arranged for a coming term.
 * A committee member proposes; the program chair reserves the date
 * (tentative), authorizes the presenter's pay, and accepts the booking once
 * its material is ready for the catalog, which makes the offering.
 */
import type { SignedInUser } from './auth';
import type { Booking, BookingStatus, ID, ISODate, NewRecord, Offering, OfferingKind, Presenter, RecordPatch } from './model';
import { can } from './roles';
import { formatShortDate, sessionDates } from './schedule';

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  proposed: 'Proposed', tentative: 'Tentative', accepted: 'Accepted', declined: 'Declined', withdrawn: 'Withdrawn',
};

/** Bookings that still hold, or ask for, their date. */
export const OPEN_BOOKING: readonly BookingStatus[] = ['proposed', 'tentative', 'accepted'];

/** What is still missing before the program chair can reserve the date. */
export function missingForReserving(b: Pick<Booking, 'presenterName' | 'presenterEmail' | 'presenterPhone' | 'title' | 'date'>): string[] {
  return [
    !b.presenterName.trim() && 'the presenter’s name',
    !b.presenterEmail?.trim() && !b.presenterPhone?.trim() && 'the presenter’s email or phone',
    !b.title.trim() && 'the title',
    !b.date && 'the date',
  ].filter((x): x is string => !!x);
}

/** What is still missing before the booking can go to the catalog editors. */
export function missingForCatalog(b: Pick<Booking, 'presenterName' | 'presenterEmail' | 'presenterPhone' | 'title' | 'date' | 'abstract' | 'bio' | 'honorariumCents' | 'honorariumAuthorizedOn'>): string[] {
  return [
    ...missingForReserving(b),
    !b.abstract.trim() && 'the description for the catalog',
    !b.bio.trim() && 'the text about the presenter',
    b.honorariumCents > 0 && !b.honorariumAuthorizedOn && 'the authorization of the presenter’s pay',
  ].filter((x): x is string => !!x);
}

/** May this person change the details of this booking? Committee members: their own, until it is decided. */
export function mayEditBooking(user: SignedInUser | null, b: Pick<Booking, 'bookedByUserId' | 'status'>): boolean {
  if (!user || b.status === 'accepted') return false;
  if (can(user.roles, 'bookings.decide')) return true;
  return can(user.roles, 'bookings.propose') && b.bookedByUserId === user.userId;
}

/**
 * What else changes with an edit: the authorization of the presenter's pay
 * goes when the amount changes, and a reserved date goes back to "proposed"
 * when somebody who may not reserve dates moves the booking.
 */
export function followUps(before: Booking, next: Pick<Booking, 'honorariumCents' | 'date' | 'start' | 'end' | 'venueId'>, mayDecide: boolean): RecordPatch<Booking> {
  const patch: RecordPatch<Booking> = {};
  if (next.honorariumCents !== before.honorariumCents && before.honorariumAuthorizedOn) {
    patch.honorariumAuthorizedOn = null;
    patch.honorariumAuthorizedBy = undefined;
  }
  const moved = next.date !== before.date || next.start !== before.start || next.end !== before.end || next.venueId !== before.venueId;
  if (moved && !mayDecide && before.status === 'tentative') patch.status = 'proposed';
  return patch;
}

export interface DateUse { kind: 'booking' | 'offering'; id: ID; label: string; start: string | null; status: string }

/** Everything already on a day: open bookings, and offerings that meet then. */
export function usesOfDate(date: ISODate, bookings: readonly Booking[], offerings: readonly Offering[], except?: ID): DateUse[] {
  const fromBooking = new Set(bookings.map(b => b.offeringId).filter(Boolean));
  const out: DateUse[] = bookings
    .filter(b => b.id !== except && b.date === date && OPEN_BOOKING.includes(b.status))
    .map(b => ({ kind: 'booking', id: b.id, label: `${b.title || 'Untitled'} (${b.presenterName})`, start: b.start, status: BOOKING_STATUS_LABELS[b.status] }));
  for (const o of offerings) {
    if (fromBooking.has(o.id) || o.status === 'cancelled' || o.status === 'archived') continue;
    if (sessionDates(o.schedule, { from: date, to: date }).includes(date)) {
      out.push({ kind: 'offering', id: o.id, label: o.title, start: 'start' in o.schedule ? o.schedule.start : null, status: o.status === 'draft' ? 'Draft offering' : 'Published offering' });
    }
  }
  return out.sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.label.localeCompare(b.label));
}

/** Bookings by date, those without a date first (they need attention), then by time. */
export function sortBookings(list: readonly Booking[]): Booking[] {
  return [...list].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || (a.start ?? '').localeCompare(b.start ?? '') || a.title.localeCompare(b.title));
}

/** The draft offering an accepted booking becomes. The number is chosen later, on the Offerings screen. */
export function offeringFromBooking(b: Booking, presenterId: ID, kinds: readonly OfferingKind[]): NewRecord<Offering> {
  return {
    termId: b.termId, number: '', title: b.title.trim(), description: b.abstract.trim(),
    kind: b.kind || kinds[0]?.key || 'lecture', category: b.category, status: 'draft',
    presenterIds: [presenterId], hostId: b.hostId, venueId: b.venueId,
    schedule: b.date ? { kind: 'single', date: b.date, start: b.start, end: b.end } : { kind: 'tba' },
    capacity: null, feeCents: 0, memberFeeCents: null, doorPriceCents: null,
    presenterFeeCents: b.honorariumCents, otherCostCents: 0, custom: {},
  };
}

export function presenterFromBooking(b: Booking): NewRecord<Presenter> {
  return {
    name: b.presenterName.trim(), bio: b.bio.trim(), defaultFeeCents: b.honorariumCents, taxFormOnFile: false, active: true, custom: {},
    ...(b.presenterEmail?.trim() ? { email: b.presenterEmail.trim() } : {}),
    ...(b.presenterPhone?.trim() ? { phone: b.presenterPhone.trim() } : {}),
  };
}

export function bookingDateText(b: Pick<Booking, 'date'>): string {
  return b.date ? formatShortDate(b.date) : 'No date yet';
}
