/**
 * What a confirmation says, for the email, the printed letter and the preview
 * alike: the places somebody holds, and what was paid and is still owed.
 */
import { registrationAccount } from '../ledger';
import type {
  Cents, Enrollment, ID, ISODate, Offering, Payment, Person, Presenter, Registration, RegistrationSource, Settings, Venue,
} from '../model';
import { howToPay } from '../org';
import { personName } from '../people';
import { describeSchedule, sessionDates } from '../schedule';
import { schoolName } from '../weekly';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sep 8, 15, 22 and Oct 6, 2026": for people who want to write them in a paper calendar. */
export function dateList(dates: readonly ISODate[]): string {
  const months: { key: string; name: string; year: string; days: number[] }[] = [];
  for (const d of dates) {
    const key = d.slice(0, 7);
    let m = months[months.length - 1];
    if (m?.key !== key) { m = { key, name: MONTHS[Number(d.slice(5, 7)) - 1], year: d.slice(0, 4), days: [] }; months.push(m); }
    m.days.push(Number(d.slice(8)));
  }
  const parts = months.map((m, i) => `${m.name} ${m.days.join(', ')}${months[i + 1]?.year === m.year ? '' : `, ${m.year}`}`);
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join('; ')} and ${parts[parts.length - 1]}`;
}

export interface PlaceLine {
  offeringId: ID;
  number: string;
  title: string;
  when: string;
  /** Every date, for something that meets more than once; '' otherwise. */
  dates: string;
  where: string;
  presenters: string[];
  priceCents: Cents;
  /** On the waitlist: the place in it. */
  position: number | null;
  /** The whole offering was cancelled. */
  offeringCancelled: boolean;
}

/** The records a message is written from. */
export interface MailRecords {
  settings: Settings;
  offerings: ReadonlyMap<ID, Offering>;
  venues: ReadonlyMap<ID, Venue>;
  presenters: ReadonlyMap<ID, Presenter>;
}

export const byId = <T extends { id: ID }>(list: readonly T[]): Map<ID, T> => new Map(list.map(x => [x.id, x]));

export function placeOf(o: Offering, { venues }: Pick<MailRecords, 'venues'>): string {
  const v = o.venueId ? venues.get(o.venueId) : undefined;
  const room = v ? [v.name, v.room].map(s => s?.trim()).filter(Boolean).join(', ') : '';
  const address = v ? [v.street, v.city].map(s => s?.trim()).filter(Boolean).join(', ') : '';
  return [room && address ? `${room} (${address})` : room || address, o.locationNote?.trim()].filter(Boolean).join('. ');
}

export const titleOf = (o: Pick<Offering, 'number' | 'title'>): string => [o.number?.trim(), o.title.trim() || '(untitled)'].filter(Boolean).join('  ');

export function placeLine(e: Enrollment, r: MailRecords): PlaceLine | null {
  const o = r.offerings.get(e.offeringId);
  if (!o) return null;
  const dates = sessionDates(o.schedule);
  return {
    offeringId: o.id, number: o.number?.trim() ?? '', title: o.title.trim() || '(untitled)',
    when: describeSchedule(o.schedule),
    // "dates" already names them in its description.
    dates: dates.length > 1 && o.schedule.kind !== 'dates' ? dateList(dates) : '',
    where: placeOf(o, r),
    presenters: o.presenterIds.map(id => r.presenters.get(id)?.name.trim()).filter((n): n is string => !!n),
    priceCents: e.priceCents,
    position: e.status === 'waitlisted' ? e.waitlistPosition ?? null : null,
    offeringCancelled: o.status === 'cancelled',
  };
}

/** In the order in which they begin. */
export function inOrder(enrollments: readonly Enrollment[], r: MailRecords): Enrollment[] {
  const first = (e: Enrollment) => { const o = r.offerings.get(e.offeringId); return o ? sessionDates(o.schedule)[0] ?? '9999' : '9999'; };
  const number = (e: Enrollment) => r.offerings.get(e.offeringId)?.number ?? '';
  return [...enrollments].sort((a, b) => first(a).localeCompare(first(b)) || number(a).localeCompare(number(b), 'en', { numeric: true }));
}

export interface ConfirmationFacts {
  school: string;
  name: string;
  code: string;
  source: RegistrationSource;
  submittedAt: string;
  places: PlaceLine[];
  waiting: PlaceLine[];
  /** What was charged when they registered. */
  chargedCents: Cents;
  /** Part of it; null when it cannot be told, because places changed since. */
  lateFeeCents: Cents | null;
  /** The places held now cost something else than what was charged. */
  changedSince: boolean;
  /** null = the payments were not looked at. */
  paidCents: Cents | null;
  balanceCents: Cents | null;
  /** Sentences; empty when nothing is owed. */
  pay: string[];
  note: string;
}

/** null when nothing is left to confirm. `enrollments` and `payments` may hold everybody's. */
export function confirmationFacts(
  reg: Registration, person: Pick<Person, 'firstName' | 'lastName'>, enrollments: readonly Enrollment[], payments: readonly Payment[] | null, r: MailRecords,
): ConfirmationFacts | null {
  if (reg.status === 'cancelled') return null;
  const mine = enrollments.filter(e => e.registrationId === reg.id);
  const held = inOrder(mine.filter(e => e.status !== 'cancelled'), r);
  const lines = (status: Enrollment['status']) => held.filter(e => e.status === status).map(e => placeLine(e, r)).filter((l): l is PlaceLine => !!l);
  const places = lines('enrolled');
  const waiting = lines('waitlisted');
  if (!places.length && !waiting.length) return null;
  const { org, communications } = r.settings;
  const sum = held.filter(e => e.status === 'enrolled').reduce((n, e) => n + e.priceCents, 0);
  const asRegistered = mine.length === held.length && reg.totalCents >= sum;
  const account = payments ? registrationAccount(reg, payments) : null;
  const owed = account ? account.balanceCents : reg.totalCents;
  return {
    school: org.name?.trim() || schoolName(org),
    name: personName(person),
    code: reg.confirmationCode,
    source: reg.source,
    submittedAt: reg.submittedAt,
    places, waiting,
    chargedCents: reg.totalCents,
    lateFeeCents: asRegistered ? reg.totalCents - sum : null,
    changedSince: !asRegistered,
    paidCents: account ? account.netPaidCents : null,
    balanceCents: account ? account.balanceCents : null,
    pay: owed > 0 ? howToPay(org, owed, reg.confirmationCode) : [],
    note: communications.confirmationNote?.trim() ?? '',
  };
}
