import { describe, expect, it } from 'vitest';
import type { Attendance, Enrollment, Offering, Payment, Person, Registration, SessionLog } from '../../src/core/model';
import {
  attendanceRows, balances, enrollmentRows, moneyByKind, moneyByMethod, moneyByOffering, paymentsWithoutTerm,
  peopleEnrolled, registrationsBySource, sliceTerm, termFigures, totalCents, type ReportData,
} from '../../src/pages/admin/reports/data';
import { TERM_NONE } from '../../src/pages/admin/reports/shared';
import { offering as offeringFactory, person as personFactory } from '../helpers/factories';
import { enrollment, payment, registration } from './helpers';

const base = (id: string) => ({ id, createdAt: '2026-08-01T00:00:00.000Z', updatedAt: '2026-08-01T00:00:00.000Z', version: 1 });
const off = (id: string, over: Partial<Offering>): Offering => ({ ...base(id), ...offeringFactory(), ...over } as Offering);
const per = (id: string, over: Partial<Person> = {}): Person => ({ ...base(id), ...personFactory(), ...over } as Person);
const reg = (id: string, personId: string, over: Partial<Registration>): Registration => ({ ...base(id), ...registration(personId), ...over } as Registration);
const enr = (id: string, personId: string, offeringId: string, over: Partial<Enrollment> = {}): Enrollment => ({ ...base(id), ...enrollment(personId, offeringId), ...over } as Enrollment);
const pay = (id: string, over: Partial<Payment>): Payment => ({ ...base(id), ...payment(), ...over } as Payment);
const ses = (id: string, offeringId: string, date: string, over: Partial<SessionLog> = {}): SessionLog => ({
  ...base(id), offeringId, date, held: true, walkInCount: 0, recordedByUserId: null, ...over,
});
const att = (id: string, offeringId: string, date: string, personId: string, present: boolean): Attendance => ({
  ...base(id), offeringId, date, personId, present,
});

/** A small fictional term: two offerings in Fall 2026, plus records that must be left out. */
function school(): ReportData {
  return {
    offerings: [
      off('o2', { termId: 't1', number: '102', title: 'Tai Chi', capacity: null }),
      off('o1', { termId: 't1', number: '101', title: 'Painting for Beginners', capacity: 20 }),
      off('o3', { termId: 't1', number: '103', title: 'Draft course', status: 'draft' }),
      off('o4', { termId: 't0', number: '201', title: 'Spring Birding' }),
      off('o5', { termId: null, number: '', title: 'Open lecture' }),
    ],
    people: [
      per('p1', { firstName: 'Pat', lastName: 'Sample' }),
      per('p2', { firstName: 'Lee', lastName: 'Adams' }),
      per('p3', { firstName: 'Kim', lastName: 'Waiting' }),
      per('p4', { firstName: 'Pat', lastName: 'Sample', mergedIntoId: 'p1' }),
    ],
    registrations: [
      reg('r1', 'p1', { termId: 't1', source: 'online', totalCents: 15500 }), // 8500 + 6000 + 1000 late fee
      reg('r2', 'p2', { termId: 't1', source: 'paper', totalCents: 8500 }),
      reg('r3', 'p3', { termId: null, source: 'phone', totalCents: 0 }), // only a waitlist place
      reg('r4', 'p2', { termId: 't1', source: 'door', status: 'cancelled', totalCents: 8500 }),
      reg('r5', 'p4', { termId: 't1', source: 'staff', totalCents: 8500 }),
      reg('r6', 'p2', { termId: 't0', source: 'online', totalCents: 8500 }),
    ],
    enrollments: [
      enr('e1', 'p1', 'o1', { registrationId: 'r1', priceCents: 8500 }),
      enr('e2', 'p1', 'o2', { registrationId: 'r1', priceCents: 6000 }),
      enr('e3', 'p2', 'o1', { registrationId: 'r2', priceCents: 8500 }),
      enr('e4', 'p3', 'o1', { registrationId: 'r3', status: 'waitlisted', waitlistPosition: 1 }),
      enr('e5', 'p4', 'o1', { registrationId: 'r5', priceCents: 8500 }),
      enr('e6', 'p2', 'o1', { status: 'cancelled' }),
      enr('e7', 'p2', 'o4', { registrationId: 'r6' }),
    ],
    payments: [
      pay('pay1', { registrationId: 'r1', personId: 'p1', amountCents: 15500, method: 'check' }),
      pay('pay2', { registrationId: 'r2', personId: 'p2', termId: 't1', amountCents: 5000, method: 'cash', receivedOn: '2026-08-21' }),
      pay('pay3', { registrationId: 'r2', personId: 'p2', termId: 't1', amountCents: 2000, method: 'cash', receivedOn: '2026-08-25' }),
      pay('pay4', { offeringId: 'o2', kind: 'door', amountCents: 500, method: 'cash' }),
      pay('pay5', { termId: 't1', kind: 'donation', amountCents: 2500, method: 'card' }),
      pay('pay6', { kind: 'donation', amountCents: 10000, method: 'check' }),
      pay('pay7', { termId: 't1', personId: 'p1', kind: 'refund', amountCents: -1000, method: 'check' }),
      pay('pay8', { termId: 't0', registrationId: 'r6', personId: 'p2', amountCents: 8500 }),
      pay('pay9', { registrationId: 'r3', personId: 'p3', amountCents: 3000, method: 'stripe' }),
    ],
    sessions: [
      ses('s1', 'o1', '2026-09-08', { walkInCount: 2 }),
      ses('s2', 'o1', '2026-09-15', { held: false }),
    ],
    attendance: [
      att('a1', 'o1', '2026-09-08', 'p1', true),
      att('a2', 'o1', '2026-09-08', 'p2', true),
      att('a3', 'o1', '2026-09-08', 'p4', false),
    ],
  };
}

describe('reports: what belongs to a term', () => {
  it('takes published offerings, their places, the registrations for the term or holding a place, and linked payments', () => {
    const s = sliceTerm(school(), 't1');
    expect(s.offerings.map(o => o.id).sort()).toEqual(['o1', 'o2']);
    expect(s.registrations.map(r => r.id).sort()).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    expect(s.payments.map(p => p.id).sort()).toEqual(['pay1', 'pay2', 'pay3', 'pay4', 'pay5', 'pay7', 'pay9']);
  });

  it('handles offerings without a term, and lists money tied to no term at all', () => {
    const d = school();
    expect(sliceTerm(d, TERM_NONE).offerings.map(o => o.id)).toEqual(['o5']);
    expect(paymentsWithoutTerm(d).map(p => p.id)).toEqual(['pay6']);
  });
});

describe('reports: registrations and places', () => {
  it('counts live registrations by how they came in, cancelled ones apart', () => {
    const r = registrationsBySource(sliceTerm(school(), 't1'));
    expect(r.rows.map(x => [x.label, x.count])).toEqual([['Online', 1], ['Paper form', 1], ['Phone', 1], ['Entered by staff', 1]]);
    expect(r.total).toBe(4);
    expect(r.cancelled).toBe(1);
  });

  it('gives places, waitlists and how full each offering is, by catalog number', () => {
    const rows = enrollmentRows(sliceTerm(school(), 't1'));
    expect(rows.map(r => r.offering.number)).toEqual(['101', '102']);
    expect(rows[0]).toMatchObject({ enrolled: 3, waitlisted: 1, cancelled: 1, capacity: 20, fillRate: 0.15 });
    expect(rows[1]).toMatchObject({ enrolled: 1, capacity: null, fillRate: null });
  });

  it('counts a merged duplicate person once', () => {
    const d = school();
    const s = sliceTerm(d, 't1');
    expect(peopleEnrolled(s, d.people)).toBe(2);
    expect(peopleEnrolled(s)).toBe(3);
  });
});

describe('reports: money', () => {
  it('totals money by method and by purpose, refunds taken off', () => {
    const s = sliceTerm(school(), 't1');
    expect(totalCents(s.payments)).toBe(27500);
    expect(moneyByMethod(s.payments).map(r => [r.label, r.count, r.cents])).toEqual([
      ['Check', 2, 14500], ['Cash', 3, 7500], ['Card', 1, 2500], ['Stripe', 1, 3000],
    ]);
    expect(moneyByKind(s.payments).map(r => [r.label, r.cents])).toEqual([
      ['Registration fees', 25500], ['At the door', 500], ['Donations', 2500], ['Refunds', -1000],
    ]);
  });

  it('shares registration payments over the offerings booked, without losing or double-counting any money', () => {
    const s = sliceTerm(school(), 't1');
    const m = moneyByOffering(s);
    expect(m.rows.map(r => [r.offering.number, r.feesCents, r.doorCents])).toEqual([['101', 15500, 0], ['102', 6000, 500]]);
    expect(m.unassignedCents).toBe(5500); // late fee 1000 + donation 2500 − refund 1000 + waitlist-only payment 3000
    const sum = m.rows.reduce((n, r) => n + r.feesCents + r.doorCents + r.otherCents, 0) + m.unassignedCents;
    expect(sum).toBe(totalCents(s.payments));
  });

  it('never pays the same place twice when a registration is paid in parts', () => {
    const d: ReportData = {
      ...school(),
      enrollments: [
        enr('x1', 'p1', 'o1', { registrationId: 'rx', priceCents: 8500 }),
        enr('x2', 'p1', 'o2', { registrationId: 'rx', priceCents: 6000 }),
      ],
      registrations: [reg('rx', 'p1', { termId: 't1', totalCents: 14500 })],
      payments: [
        pay('q2', { registrationId: 'rx', amountCents: 8500, receivedOn: '2026-08-30' }),
        pay('q1', { registrationId: 'rx', amountCents: 8500, receivedOn: '2026-08-10' }),
      ],
    };
    const m = moneyByOffering(sliceTerm(d, 't1'));
    expect(m.rows.map(r => r.feesCents)).toEqual([8500, 6000]);
    expect(m.unassignedCents).toBe(2500);
  });

  it('works out who owes and who is owed, following merged records, largest debt first', () => {
    const d = school();
    const rows = balances(sliceTerm(d, 't1'), d.people);
    expect(rows.map(r => [r.name, r.chargedCents, r.paidCents, r.balanceCents])).toEqual([
      // 8500 + 6000 + 1000 late fee + 8500 (place booked under the merged duplicate); paid 15500 − 1000 refund
      ['Pat Sample', 24000, 14500, 9500],
      ['Lee Adams', 8500, 7000, 1500],
      // paid for a waitlist place, so the school owes Kim
      ['Kim Waiting', 0, 3000, -3000],
    ]);
  });
});

describe('reports: attendance and comparing terms', () => {
  it('gives attendance per offering from the marks taken, leaving out meetings not held', () => {
    const d = school();
    const rows = attendanceRows(sliceTerm(d, 't1'), d.sessions, d.attendance);
    expect(rows[0]).toMatchObject({ offeringId: 'o1', enrolled: 3, meetingsRecorded: 1, meetingsCancelled: 1, present: 2, marked: 3, walkIns: 2 });
    expect(rows[0].rate).toBeCloseTo(2 / 3);
    expect(rows[1]).toMatchObject({ offeringId: 'o2', marked: 0, rate: null });
  });

  it('sums each term for the side-by-side comparison', () => {
    const d = school();
    expect(termFigures(d, 't1')).toEqual({
      offerings: 2, registrations: 4, placesTaken: 4, waitlisted: 1, people: 2, meetingsHeld: 1,
      attendanceRate: 2 / 3, walkIns: 2, receivedCents: 27500, owedCents: 11000,
    });
    expect(termFigures(d, 't0')).toMatchObject({ offerings: 1, registrations: 1, placesTaken: 1, receivedCents: 8500, owedCents: 0, attendanceRate: null });
  });
});
