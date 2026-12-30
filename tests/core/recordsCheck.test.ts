/** "Things to check": every rule finds its slip, stays quiet otherwise, and keeps to what the viewer may see. */
import { describe, expect, it } from 'vitest';
import type { BackupCollections } from '../../src/core/backup';
import type { Enrollment, Offering, Payment, Person, Registration, SessionLog, Venue } from '../../src/core/model';
import { checkRecords } from '../../src/core/recordsCheck';
import type { ReportRecords } from '../../src/core/reports/context';
import { demo } from '../reports/helpers';

const TODAY = '2026-10-15';
const base = { version: 1, createdAt: '2026-08-01T12:00:00.000Z', updatedAt: '2026-08-01T12:00:00.000Z' };
const single = (date: string, start: string | null = '10:00', end: string | null = '11:00') => ({ kind: 'single', date, start, end });
const off = (id: string, over: object = {}) => ({
  ...base, id, termId: 't', number: id, title: `Class ${id}`, description: 'About it.', kind: 'lecture', category: 'Arts', status: 'published', presenterIds: ['p'], hostId: null, venueId: 'v',
  schedule: single('2026-11-01'), capacity: 10, feeCents: 1000, memberFeeCents: null, doorPriceCents: null, presenterFeeCents: 0, otherCostCents: 0, custom: {}, ...over,
}) as unknown as Offering;
const who = (id: string, over: object = {}) => ({ ...base, id, firstName: 'Pat', lastName: id, email: 'pat@example.org', birthDate: null, memberStatus: 'none', memberSince: null, contactPrefs: { email: true, sms: false, mail: true }, mergedIntoId: null, custom: {}, ...over }) as unknown as Person;
const place = (id: string, personId: string, offeringId: string, over: object = {}) => ({ ...base, id, registrationId: null, personId, offeringId, priceCents: 1000, status: 'enrolled', waitlistPosition: null, custom: {}, ...over }) as Enrollment;
const reg = (id: string, personId: string, over: object = {}) => ({ ...base, id, personId, termId: 't', source: 'online', status: 'confirmed', confirmationCode: id, submittedAt: base.createdAt, enteredByUserId: null, totalCents: 1000, custom: {}, ...over }) as unknown as Registration;
const pay = (id: string, personId: string | null, over: object = {}) => ({ ...base, id, personId, registrationId: null, offeringId: null, termId: null, kind: 'registration', method: 'check', amountCents: 1000, receivedOn: '2026-10-10', batchId: null, recordedByUserId: null, ...over }) as Payment;
const VENUE = { ...base, id: 'v', name: 'Birch Hall', room: 'Room 1', capacity: 20, active: true } as Venue;

const found = (r: ReportRecords, reads: (c: string) => boolean = () => true) =>
  Object.fromEntries(checkRecords({ venues: [VENUE], ...r }, TODAY, reads).filter(c => c.items.length).map(c => [c.key, c.items.map(i => `${i.what} | ${i.problem}`)]));

describe('the program', () => {
  it('finds a room used twice, once for each pair of classes', () => {
    const weekly = { kind: 'dates', dates: ['2026-11-02', '2026-11-09', '2026-11-16'], start: '10:00', end: '11:00' };
    expect(found({ offerings: [off('1', { schedule: weekly }), off('2', { schedule: { ...weekly, start: '10:30', end: '12:00' } }), off('3', { status: 'cancelled', schedule: weekly })] })).toEqual({
      rooms: [expect.stringMatching(/^1 · Class 1, and 2 · Class 2 \| Birch Hall, Room 1, Nov 2, 2026, 10:30 AM to 11:00 AM, and 2 later dates$/)],
    });
  });
  it('finds what is missing, numbers given twice and more places than chairs, but not in what is over', () => {
    const none = { schedule: { kind: 'tba' }, venueId: null, presenterIds: [], description: ' ' };
    const book = { ...none, schedule: { kind: 'tba', never: true }, description: 'The textbook for number 1.' };
    const out = found({ offerings: [off('1', none), off('5', book), off('2', { capacity: 30, schedule: single('2026-11-02') }), off('9', { number: ' 2', schedule: single('2026-11-03') }), off('4', { schedule: single('2026-09-01'), venueId: null, number: '2' })] });
    expect(out).toEqual({
      missing: ['1 · Class 1 | Without the dates, the place, the presenter and the description'],
      numbers: ['Number 2 | Class 2, Class 9'],
      capacity: ['2 · Class 2 | 30 places, but the room holds 20'],
    });
  });
});

describe('registrations and attendance', () => {
  it('finds full, free, doubled, clashing and lost places, and people nobody can reach', () => {
    const offerings = [off('1', { capacity: 1 }), off('2', { capacity: 2, schedule: single('2026-11-01', '10:30', '12:00'), venueId: null, locationNote: 'Garden' }), off('3', { status: 'cancelled' })];
    const out = found({
      offerings, people: [who('A'), who('B', { email: ' ' }), who('C')], registrations: [reg('r1', 'C', { status: 'cancelled' })],
      enrollments: [
        place('1', 'A', '1'), place('2', 'B', '1'), place('3', 'A', '2'), place('4', 'C', '2', { status: 'waitlisted' }), place('5', 'C', '3'),
        place('6', 'C', '1', { status: 'cancelled' }), place('7', 'C', '1', { registrationId: 'r1' }), place('8', 'B', '1', { status: 'waitlisted' }),
      ],
    });
    expect(out).toEqual({
      over: ['1 · Class 1 | 3 enrolled for 1 place'],
      waiting: ['2 · Class 2 | 1 place free, 1 waiting'],
      gone: ['Pat C: 3 · Class 3 | The class is cancelled', 'Pat C: 1 · Class 1 | The registration is cancelled'],
      twice: ['Pat B | 1 · Class 1'],
      clash: ['Pat A | 1 · Class 1, and 2 · Class 2: Nov 1, 2026'],
      unreachable: ['Pat B | No phone number, email or address'],
    });
  });
  it('finds meetings of the last weeks without attendance', () => {
    const o = off('1', { schedule: { kind: 'dates', dates: ['2026-06-01', '2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22'], start: '10:00', end: '11:00' } });
    const sessions = [{ ...base, id: 's', offeringId: '1', date: '2026-10-08', held: false, walkInCount: 0 }] as unknown as SessionLog[];
    expect(found({ offerings: [o], enrollments: [place('1', 'A', '1')], people: [who('A')], sessions })).toEqual({ attendance: ['1 · Class 1 | Oct 1, 2026'] });
  });
});

describe('money', () => {
  it('finds doubled payments, but not two registrations paid with one check', () => {
    const out = found({ people: [who('A'), who('B')], payments: [
      pay('1', 'A', { batchId: 'b' }), pay('2', 'A', { batchId: 'b' }),
      pay('3', 'B', { batchId: 'b', checkNumber: '77', registrationId: 'r1' }), pay('4', 'B', { batchId: 'b', checkNumber: '0077', receivedOn: '2026-10-12', registrationId: 'r2' }),
      pay('5', 'B', { batchId: 'b', amountCents: 500 }), pay('6', 'B', { batchId: 'b', amountCents: 500 }), pay('7', 'B', { batchId: 'b', amountCents: -500, reversesPaymentId: '6' }),
    ] });
    expect(out).toEqual({ 'payment-twice': ['Pat A | 2 times $10.00: Oct 10, 2026'] });
  });
  it('finds what was paid too much and checks that were never taken to the bank', () => {
    const out = found({ people: [who('A')], registrations: [reg('r1', 'A')], payments: [pay('1', 'A', { registrationId: 'r1', amountCents: 1500, method: 'cash' }), pay('2', null, { receivedOn: '2026-09-01', checkNumber: '12', kind: 'donation' })] });
    expect(out).toEqual({ overpaid: ['Pat A | $5.00 too much'], deposit: ['Somebody | $10.00, received Sep 1, 2026'].map(() => 'Check 12 | $10.00, received Sep 1, 2026') });
  });
});

describe('what the viewer may see', () => {
  it('leaves out checks that need other records, instead of finding nothing', () => {
    const keys = checkRecords({ offerings: [], venues: [] }, TODAY, c => c === 'offerings' || c === 'venues').map(c => c.key);
    expect(keys).toEqual(['rooms', 'missing', 'numbers', 'capacity']);
    expect(checkRecords({}, TODAY, () => false)).toEqual([]);
  });
  it('runs on the whole demonstration school, with a place to go for everything it finds', () => {
    const { settings: _s, ...rest } = demo() as BackupCollections;
    const items = checkRecords(rest as ReportRecords, '2026-12-28', () => true).flatMap(c => c.items);
    expect(items.every(i => i.to.startsWith('/admin/') && i.what && i.problem)).toBe(true);
  });
});
