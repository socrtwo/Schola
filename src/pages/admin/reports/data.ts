/**
 * Figures for the interim reports. Pure functions over records, so the full
 * reports unit (any field, chart builder, PDF/Excel) can reuse and test them.
 *
 * A "term" here is a term id, or TERM_NONE for offerings without a term.
 * Money is integer cents throughout.
 */
import { offeringAttendance, walkInTotal, type OfferingAttendance } from '../../../core/attendance';
import type {
  Attendance, Cents, Enrollment, ID, Offering, Payment, PaymentKind, PaymentMethod, Person, Registration,
  RegistrationSource, SessionLog,
} from '../../../core/model';
import { allocateSequential } from '../../../core/money';
import { personName } from '../../../core/people';
import { byNumber, offeringInTerm, TERM_NONE } from './shared';

export interface ReportData {
  offerings: readonly Offering[];
  enrollments: readonly Enrollment[];
  registrations: readonly Registration[];
  payments: readonly Payment[];
  sessions: readonly SessionLog[];
  attendance: readonly Attendance[];
  people: readonly Person[];
}

export interface TermSlice {
  termKey: string;
  offerings: Offering[];
  offeringIds: Set<ID>;
  enrollments: Enrollment[];
  registrations: Registration[];
  payments: Payment[];
}

/**
 * The records that belong to a term: its offerings (drafts left out), their
 * enrollments, the registrations made for the term or holding a place in one
 * of its offerings, and the payments marked with the term or tied to one of
 * those registrations or offerings.
 */
export function sliceTerm(data: ReportData, termKey: string): TermSlice {
  const offerings = data.offerings.filter(o => o.status !== 'draft' && offeringInTerm(o, termKey));
  const offeringIds = new Set(offerings.map(o => o.id));
  const enrollments = data.enrollments.filter(e => offeringIds.has(e.offeringId));
  const regIdsFromPlaces = new Set(enrollments.map(e => e.registrationId).filter((x): x is ID => !!x));
  const termId = termKey === TERM_NONE ? null : termKey;
  const registrations = data.registrations.filter(r => regIdsFromPlaces.has(r.id) || (termId !== null && r.termId === termId));
  const regIds = new Set(registrations.map(r => r.id));
  const payments = data.payments.filter(p => (termId !== null && p.termId === termId)
    || (p.termId === null && ((p.registrationId !== null && regIds.has(p.registrationId)) || (p.offeringId !== null && offeringIds.has(p.offeringId)))));
  return { termKey, offerings, offeringIds, enrollments, registrations, payments };
}

/** Payments that belong to no term at all (general donations, memberships…). */
export function paymentsWithoutTerm(data: ReportData): Payment[] {
  return data.payments.filter(p => p.termId === null && p.registrationId === null && p.offeringId === null);
}

// ── Overview ────────────────────────────────────────────────────────────────

export const SOURCE_WORDS: Record<RegistrationSource, string> = {
  online: 'Online', paper: 'Paper form', phone: 'Phone', door: 'At the door', staff: 'Entered by staff', import: 'Imported',
};

export interface CountRow<K extends string> { key: K; label: string; count: number }

/** Registrations by how they came in (cancelled registrations counted separately). */
export function registrationsBySource(slice: TermSlice): { rows: CountRow<RegistrationSource>[]; cancelled: number; total: number } {
  const live = slice.registrations.filter(r => r.status !== 'cancelled');
  const rows = (Object.keys(SOURCE_WORDS) as RegistrationSource[])
    .map(key => ({ key, label: SOURCE_WORDS[key], count: live.filter(r => r.source === key).length }))
    .filter(r => r.count > 0);
  return { rows, cancelled: slice.registrations.length - live.length, total: live.length };
}

export interface EnrollmentRow {
  offering: Offering;
  enrolled: number;
  waitlisted: number;
  cancelled: number;
  capacity: number | null;
  /** enrolled ÷ capacity; null when there is no limit. */
  fillRate: number | null;
}

/** Places taken in each offering, by catalog number. */
export function enrollmentRows(slice: TermSlice): EnrollmentRow[] {
  return [...slice.offerings].sort(byNumber).map(o => {
    const mine = slice.enrollments.filter(e => e.offeringId === o.id);
    const enrolled = mine.filter(e => e.status === 'enrolled').length;
    return {
      offering: o,
      enrolled,
      waitlisted: mine.filter(e => e.status === 'waitlisted').length,
      cancelled: mine.filter(e => e.status === 'cancelled').length,
      capacity: o.capacity,
      fillRate: o.capacity && o.capacity > 0 ? enrolled / o.capacity : null,
    };
  });
}

/**
 * Follows merged person records to the record they were merged into, so a
 * duplicate is counted once. Without the people list, ids are used as they are.
 */
export function personResolver(people: readonly Person[]): (id: ID) => ID {
  const into = new Map(people.filter(p => p.mergedIntoId).map(p => [p.id, p.mergedIntoId as ID]));
  return id => {
    let cur = id;
    for (let i = 0; i < 10 && into.has(cur); i++) cur = into.get(cur)!;
    return cur;
  };
}

/** Distinct people holding at least one place (enrolled) in the term. */
export function peopleEnrolled(slice: TermSlice, people: readonly Person[] = []): number {
  const resolve = personResolver(people);
  return new Set(slice.enrollments.filter(e => e.status === 'enrolled').map(e => resolve(e.personId))).size;
}

// ── Money ───────────────────────────────────────────────────────────────────

export const METHOD_WORDS: Record<PaymentMethod, string> = {
  check: 'Check', cash: 'Cash', card: 'Card', paypal: 'PayPal', stripe: 'Stripe', bank: 'Bank transfer', other: 'Other',
};

export const KIND_WORDS: Record<PaymentKind, string> = {
  registration: 'Registration fees', door: 'At the door', donation: 'Donations', membership: 'Memberships',
  materials: 'Materials', 'late-fee': 'Late fees', refund: 'Refunds', other: 'Other',
};

export interface MoneyRow<K extends string> { key: K; label: string; count: number; cents: Cents }

function group<K extends string>(payments: readonly Payment[], keyOf: (p: Payment) => K, words: Record<K, string>): MoneyRow<K>[] {
  const out = new Map<K, MoneyRow<K>>();
  for (const p of payments) {
    const key = keyOf(p);
    const row = out.get(key) ?? { key, label: words[key] ?? key, count: 0, cents: 0 };
    row.count += 1;
    row.cents += p.amountCents;
    out.set(key, row);
  }
  const order = Object.keys(words);
  return [...out.values()].sort((a, b) => {
    const ia = order.indexOf(a.key); const ib = order.indexOf(b.key);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.key.localeCompare(b.key);
  });
}

/** Money received by method (refunds are negative and reduce their method's total). */
export const moneyByMethod = (payments: readonly Payment[]) => group(payments, p => p.method, METHOD_WORDS);
/** Money received by what it was for. */
export const moneyByKind = (payments: readonly Payment[]) => group(payments, p => p.kind, KIND_WORDS);
export const totalCents = (payments: readonly Payment[]): Cents => payments.reduce((n, p) => n + p.amountCents, 0);

/** Payment kinds that pay for places (and are therefore set against what people owe). */
export const FEE_KINDS: readonly PaymentKind[] = ['registration', 'late-fee', 'refund'];

export interface BalanceRow {
  personId: ID;
  name: string;
  /** Prices of places held (enrolled) plus late fees. */
  chargedCents: Cents;
  /** Registration and late-fee payments, less refunds. */
  paidCents: Cents;
  /** charged − paid: above zero they owe, below zero the school owes them (a credit). */
  balanceCents: Cents;
}

/**
 * What each person owes for the term. Charges are the prices of the places
 * they hold now (waitlisted and cancelled places cost nothing) plus each
 * registration's late fee (its total less the prices of the places it
 * booked). Payments are registration and late-fee payments less refunds.
 * Donations, memberships, materials and door money are not set against fees.
 */
export function balances(slice: TermSlice, people: readonly Person[]): BalanceRow[] {
  const regById = new Map(slice.registrations.map(r => [r.id, r]));
  const resolve = personResolver(people);
  const charged = new Map<ID, Cents>();
  const paid = new Map<ID, Cents>();
  const add = (m: Map<ID, Cents>, id: ID, c: Cents) => { const key = resolve(id); m.set(key, (m.get(key) ?? 0) + c); };

  for (const e of slice.enrollments) if (e.status === 'enrolled') add(charged, e.personId, e.priceCents);
  for (const r of slice.registrations) {
    if (r.status === 'cancelled') continue;
    const booked = slice.enrollments.filter(e => e.registrationId === r.id && e.status !== 'waitlisted')
      .reduce((n, e) => n + e.priceCents, 0);
    const lateFee = Math.max(0, r.totalCents - booked);
    if (lateFee > 0) add(charged, r.personId, lateFee);
  }
  for (const p of slice.payments) {
    if (!FEE_KINDS.includes(p.kind)) continue;
    const personId = p.personId ?? (p.registrationId ? regById.get(p.registrationId)?.personId : undefined);
    if (personId) add(paid, personId, p.amountCents);
  }

  const names = new Map(people.map(p => [p.id, personName(p)]));
  const ids = new Set([...charged.keys(), ...paid.keys()]);
  return [...ids].map(personId => {
    const c = charged.get(personId) ?? 0;
    const pd = paid.get(personId) ?? 0;
    return { personId, name: names.get(personId) || '(person record not found)', chargedCents: c, paidCents: pd, balanceCents: c - pd };
  }).filter(r => r.balanceCents !== 0)
    .sort((a, b) => b.balanceCents - a.balanceCents || a.name.localeCompare(b.name));
}

export interface OfferingMoneyRow { offering: Offering; feesCents: Cents; doorCents: Cents; otherCents: Cents }

/**
 * Money received for each offering. Payments that name the offering count
 * in full. A registration payment covering several offerings is shared out
 * over that registration's places in the order they were booked, oldest
 * payment first, never paying a place twice (an estimate, labelled as one on
 * screen). Late fees, refunds, overpayments and payments tied to no offering
 * are returned as `unassignedCents`.
 */
export function moneyByOffering(slice: TermSlice): { rows: OfferingMoneyRow[]; unassignedCents: Cents } {
  const rows = new Map([...slice.offerings].sort(byNumber).map(o => [o.id, { offering: o, feesCents: 0, doorCents: 0, otherCents: 0 }]));
  const offeringOf = new Map(slice.enrollments.map(e => [e.id, e.offeringId]));
  const due = new Map<ID, { key: string; dueCents: Cents }[]>();
  let unassigned = 0;
  const ordered = [...slice.payments].sort((a, b) => a.receivedOn.localeCompare(b.receivedOn) || a.createdAt.localeCompare(b.createdAt));
  for (const p of ordered) {
    const row = p.offeringId ? rows.get(p.offeringId) : undefined;
    if (row) {
      if (p.kind === 'door') row.doorCents += p.amountCents;
      else if (FEE_KINDS.includes(p.kind)) row.feesCents += p.amountCents;
      else row.otherCents += p.amountCents;
      continue;
    }
    if (p.registrationId && p.kind === 'registration' && p.amountCents > 0) {
      let places = due.get(p.registrationId);
      if (!places) {
        places = slice.enrollments
          .filter(e => e.registrationId === p.registrationId && e.status !== 'waitlisted' && rows.has(e.offeringId))
          .map(e => ({ key: e.id, dueCents: e.priceCents }));
        due.set(p.registrationId, places);
      }
      const { applied, remainderCents } = allocateSequential(p.amountCents, places);
      for (const a of applied) {
        rows.get(offeringOf.get(a.key)!)!.feesCents += a.amountCents;
        const place = places.find(x => x.key === a.key);
        if (place) place.dueCents -= a.amountCents;
      }
      unassigned += remainderCents;
      continue;
    }
    unassigned += p.amountCents;
  }
  return { rows: [...rows.values()], unassignedCents: unassigned };
}

// ── Attendance ──────────────────────────────────────────────────────────────

export interface AttendanceRow extends OfferingAttendance { offering: Offering; enrolled: number }

export function attendanceRows(slice: TermSlice, sessions: readonly SessionLog[], attendance: readonly Attendance[]): AttendanceRow[] {
  return enrollmentRows(slice).map(r => ({
    ...offeringAttendance(r.offering, sessions, attendance),
    offering: r.offering,
    enrolled: r.enrolled,
  }));
}

// ── Comparing terms ─────────────────────────────────────────────────────────

export interface TermFigures {
  offerings: number;
  registrations: number;
  placesTaken: number;
  waitlisted: number;
  people: number;
  meetingsHeld: number;
  attendanceRate: number | null;
  walkIns: number;
  receivedCents: Cents;
  owedCents: Cents;
}

export function termFigures(data: ReportData, termKey: string): TermFigures {
  const slice = sliceTerm(data, termKey);
  const att = attendanceRows(slice, data.sessions, data.attendance);
  const present = att.reduce((n, a) => n + a.present, 0);
  const marked = att.reduce((n, a) => n + a.marked, 0);
  const bal = balances(slice, data.people);
  return {
    offerings: slice.offerings.filter(o => o.status !== 'cancelled').length,
    registrations: slice.registrations.filter(r => r.status !== 'cancelled').length,
    placesTaken: slice.enrollments.filter(e => e.status === 'enrolled').length,
    waitlisted: slice.enrollments.filter(e => e.status === 'waitlisted').length,
    people: peopleEnrolled(slice, data.people),
    meetingsHeld: att.reduce((n, a) => n + a.meetingsRecorded, 0),
    attendanceRate: marked > 0 ? present / marked : null,
    walkIns: walkInTotal(data.sessions, { offeringIds: slice.offeringIds }),
    receivedCents: totalCents(slice.payments),
    owedCents: bal.filter(b => b.balanceCents > 0).reduce((n, b) => n + b.balanceCents, 0),
  };
}
