import { describe, expect, it } from 'vitest';
import {
  assembleRoster, attendanceChanges, attendanceSheetFields, defaultMeetingDate, formatCustomValue, formatRate,
  meetingAttendance, offeringAttendance, oneLineAddress, rosterTable, walkInTotal,
} from '../../src/core/attendance';
import type {
  Attendance, CustomFieldDef, Enrollment, Offering, Person, Registration, SessionLog,
} from '../../src/core/model';
import { offering as offeringFactory, person as personFactory } from '../helpers/factories';

const base = (id: string) => ({ id, createdAt: '2026-08-01T00:00:00.000Z', updatedAt: '2026-08-01T00:00:00.000Z', version: 1 });
const mkPerson = (id: string, over: Partial<Person> = {}): Person => ({ ...base(id), ...personFactory(), ...over } as Person);
const mkOffering = (id: string, over: Partial<Offering> = {}): Offering => ({ ...base(id), ...offeringFactory(), ...over } as Offering);
const mkEnrollment = (id: string, personId: string, over: Partial<Enrollment> = {}): Enrollment => ({
  ...base(id), registrationId: null, personId, offeringId: 'o1', priceCents: 8500, status: 'enrolled',
  waitlistPosition: null, custom: {}, ...over,
});
const mkAttendance = (id: string, personId: string, date: string, present: boolean, over: Partial<Attendance> = {}): Attendance => ({
  ...base(id), offeringId: 'o1', date, personId, present, ...over,
});
const mkSession = (id: string, date: string, over: Partial<SessionLog> = {}): SessionLog => ({
  ...base(id), offeringId: 'o1', date, held: true, walkInCount: 0, recordedByUserId: null, ...over,
});
const field = (over: Partial<CustomFieldDef>): CustomFieldDef => ({
  key: 'k', label: 'K', entity: 'person', type: 'text', order: 1, onAttendanceSheet: true, ...over,
});

const FIELDS: CustomFieldDef[] = [
  field({ key: 'lunch', label: 'Lunch choice', entity: 'enrollment', type: 'choice', order: 2 }),
  field({ key: 'medical', label: 'Medical notes', entity: 'person', sensitive: true, order: 3 }),
  field({ key: 'parking', label: 'Parking permit', entity: 'registration', type: 'yesno', order: 1 }),
  field({ key: 'shirt', label: 'Shirt size', entity: 'person', onAttendanceSheet: false, order: 4 }),
  field({ key: 'room', label: 'Room', entity: 'offering', order: 5 }),
];

describe('attendance sheet columns', () => {
  it('keeps fields marked for the sheet on person, registration and enrollment, in order', () => {
    expect(attendanceSheetFields(FIELDS, { canViewContact: true }).map(f => f.key)).toEqual(['parking', 'lunch', 'medical']);
  });
  it('leaves sensitive fields out for viewers without contact access', () => {
    expect(attendanceSheetFields(FIELDS, { canViewContact: false }).map(f => f.key)).toEqual(['parking', 'lunch']);
  });
  it('formats values for people to read', () => {
    expect(formatCustomValue({ type: 'yesno' }, true)).toBe('Yes');
    expect(formatCustomValue({ type: 'yesno' }, 'no')).toBe('No');
    expect(formatCustomValue({ type: 'date' }, '2026-09-08')).toBe('Sep 8, 2026');
    expect(formatCustomValue({ type: 'number' }, 3)).toBe('3');
    expect(formatCustomValue({ type: 'text' }, null)).toBe('');
  });
});

describe('assembleRoster', () => {
  const people = [
    mkPerson('p1', { firstName: 'Ann', lastName: 'Zeller', street: '12 Elm St', city: 'Springfield', state: 'IL', zip: '62701', phone: '5555550101', custom: { medical: 'Uses a cane' } }),
    mkPerson('p2', { firstName: 'Bo', lastName: 'Adams', email: 'bo@example.org', phone: '555-0102' }),
    mkPerson('p3', { firstName: 'Cy', lastName: 'Moss', email: 'cy@example.org' }),
    mkPerson('p4', { firstName: 'Di', lastName: 'Ng' }),
    mkPerson('old', { firstName: 'Bo', lastName: 'Adams', mergedIntoId: 'p2' }),
  ];
  const registrations: Registration[] = [{
    ...base('r1'), personId: 'p1', termId: null, source: 'paper', status: 'confirmed', confirmationCode: 'AAA-BBB',
    submittedAt: '2026-08-01T00:00:00.000Z', enteredByUserId: null, totalCents: 8500,
    confirmation: { emailedAt: null, textedAt: null, mailedAt: null, printedAt: null }, custom: { parking: true },
  }];
  const enrollments = [
    mkEnrollment('e1', 'p1', { registrationId: 'r1', custom: { lunch: 'Vegetarian' } }),
    mkEnrollment('e2', 'p2'),
    mkEnrollment('e3', 'p3', { status: 'waitlisted', waitlistPosition: 2 }),
    mkEnrollment('e4', 'p4', { status: 'waitlisted', waitlistPosition: 1 }),
    mkEnrollment('e5', 'gone'),
    mkEnrollment('e6', 'p1', { status: 'cancelled' }),
    mkEnrollment('e7', 'p3', { offeringId: 'other' }),
  ];

  it('lists enrolled people by last name and the waitlist separately, in waitlist order', () => {
    const r = assembleRoster({ offeringId: 'o1', enrollments, people, registrations, customFields: FIELDS, canViewContact: true });
    expect(r.enrolled.map(x => x.lastFirst)).toEqual(['(person record missing)', 'Adams, Bo', 'Zeller, Ann']);
    expect(r.waitlisted.map(x => x.name)).toEqual(['Di Ng', 'Cy Moss']);
    expect(r.enrolled.find(x => x.personId === 'gone')?.missingPerson).toBe(true);
  });

  it('fills contact details and custom columns from person, registration and enrollment', () => {
    const r = assembleRoster({ offeringId: 'o1', enrollments, people, registrations, customFields: FIELDS, canViewContact: true });
    const ann = r.enrolled.find(x => x.personId === 'p1')!;
    expect(ann.contact).toMatchObject({ address: '12 Elm St, Springfield, IL 62701', phone: '(555) 555-0101', email: 'pat@example.org' });
    expect(ann.custom).toEqual({ parking: 'Yes', lunch: 'Vegetarian', medical: 'Uses a cane' });
  });

  it('hides contact details and sensitive fields from viewers without contact access', () => {
    const r = assembleRoster({ offeringId: 'o1', enrollments, people, registrations, customFields: FIELDS, canViewContact: false });
    expect(r.contactVisible).toBe(false);
    expect(r.enrolled.every(x => x.contact === null)).toBe(true);
    expect(r.columns.map(c => c.key)).toEqual(['parking', 'lunch']);
    expect(r.enrolled.find(x => x.personId === 'p1')!.custom).not.toHaveProperty('medical');
  });

  it('shows only email addresses to viewers who may see email but not other contact details', () => {
    const r = assembleRoster({ offeringId: 'o1', enrollments, people, registrations, customFields: FIELDS, canViewContact: false, canViewEmail: true });
    expect(r.contactVisible).toBe(false);
    expect(r.emailVisible).toBe(true);
    expect(r.enrolled.find(x => x.personId === 'p2')!.contact).toEqual({ address: '', street: '', city: '', state: '', zip: '', phone: '', email: 'bo@example.org' });
    expect(r.columns.map(c => c.key)).toEqual(['parking', 'lunch']);
    const t = rosterTable(r);
    expect(t[0]).toEqual(['No.', 'Last name, first name', 'Status', 'Email', 'Parking permit', 'Lunch choice']);
    const text = t.flat().join(' ');
    expect(text).toContain('bo@example.org');
    expect(text).not.toContain('Elm St');
    expect(text).not.toContain('555');
  });

  it('follows a staff merge to the kept record and never lists one person twice', () => {
    const r = assembleRoster({
      offeringId: 'o1', people, canViewContact: false,
      enrollments: [mkEnrollment('a', 'old', { status: 'waitlisted', waitlistPosition: 1 }), mkEnrollment('b', 'p2')],
    });
    expect(r.enrolled.map(x => x.personId)).toEqual(['p2']);
    expect(r.waitlisted).toEqual([]);
  });

  it('never merges two different people who share a name', () => {
    const twins = [mkPerson('t1', { firstName: 'Sam', lastName: 'Lee' }), mkPerson('t2', { firstName: 'Sam', lastName: 'Lee' })];
    const r = assembleRoster({ offeringId: 'o1', people: twins, canViewContact: false, enrollments: [mkEnrollment('a', 't1'), mkEnrollment('b', 't2')] });
    expect(r.enrolled.map(x => x.personId)).toEqual(['t1', 't2']);
  });

  it('builds a CSV table with blank extra columns, and contact columns only when allowed', () => {
    const open = assembleRoster({ offeringId: 'o1', enrollments, people, registrations, customFields: FIELDS, canViewContact: true });
    const t = rosterTable(open, { includeWaitlist: true, extraColumns: ['Paid', '  ', 'Lunch'] });
    expect(t[0]).toEqual(['No.', 'Last name, first name', 'Status', 'Street', 'City', 'State', 'ZIP', 'Phone', 'Email',
      'Parking permit', 'Lunch choice', 'Medical notes', 'Paid', 'Lunch']);
    expect(t).toHaveLength(1 + 3 + 2);
    expect(t[3].slice(0, 3)).toEqual(['3', 'Zeller, Ann', 'Enrolled']);
    expect(t[3].slice(-2)).toEqual(['', '']);
    expect(t[4][2]).toBe('Waitlisted (1)');

    const closed = assembleRoster({ offeringId: 'o1', enrollments, people, customFields: FIELDS, canViewContact: false });
    const t2 = rosterTable(closed);
    expect(t2[0]).toEqual(['No.', 'Last name, first name', 'Status', 'Parking permit', 'Lunch choice']);
    expect(t2.flat().join(' ')).not.toContain('example.org');
  });

  it('writes an address on one line, leaving out blanks', () => {
    expect(oneLineAddress({ street: '1 Main St', city: '', state: 'OH', zip: '' })).toBe('1 Main St, OH');
    expect(oneLineAddress({})).toBe('');
  });
});

describe('counting attendance', () => {
  const sessions = [
    mkSession('s1', '2026-09-08', { walkInCount: 3 }),
    mkSession('s2', '2026-09-15', { held: false, walkInCount: 9 }),
    mkSession('s3', '2026-09-22', { walkInCount: 1 }),
    mkSession('x', '2026-09-08', { offeringId: 'other', walkInCount: 5 }),
  ];
  const attendance = [
    mkAttendance('a1', 'p1', '2026-09-08', true),
    mkAttendance('a2', 'p2', '2026-09-08', true),
    mkAttendance('a3', 'p3', '2026-09-08', false),
    mkAttendance('a4', 'p1', '2026-09-15', true),
    mkAttendance('a5', 'p1', '2026-09-22', false),
    mkAttendance('a6', 'p2', '2026-09-22', false),
    mkAttendance('a7', 'p3', '2026-09-29', true),
  ];

  it('gives the rate for one meeting', () => {
    const m = meetingAttendance('o1', '2026-09-08', sessions, attendance);
    expect(m).toMatchObject({ held: true, present: 2, absent: 1, walkIns: 3, recorded: true });
    expect(m.rate).toBeCloseTo(2 / 3);
  });

  it('does not count a meeting that was not held', () => {
    const m = meetingAttendance('o1', '2026-09-15', sessions, attendance);
    expect(m).toMatchObject({ held: false, present: 0, absent: 0, walkIns: 0, rate: null });
  });

  it('reports nothing recorded for a meeting with no records', () => {
    expect(meetingAttendance('o1', '2026-10-06', sessions, attendance)).toMatchObject({ held: null, recorded: false, rate: null });
  });

  it('totals an offering over every recorded meeting', () => {
    const o = offeringAttendance(mkOffering('o1'), sessions, attendance);
    expect(o.scheduledMeetings).toBe(6);
    expect(o.meetings.map(m => m.date)).toEqual(['2026-09-08', '2026-09-15', '2026-09-22', '2026-09-29']);
    expect(o.meetingsRecorded).toBe(3);
    expect(o.meetingsCancelled).toBe(1);
    expect(o.present).toBe(3);
    expect(o.marked).toBe(6);
    expect(o.rate).toBeCloseTo(0.5);
    expect(o.walkIns).toBe(4);
    expect(formatRate(o.rate)).toBe('50%');
    expect(formatRate(null)).toBe('No marks yet');
  });

  it('uses the latest mark when a duplicate slipped in', () => {
    const dup = [
      mkAttendance('d1', 'p1', '2026-09-08', false),
      mkAttendance('d2', 'p1', '2026-09-08', true, { updatedAt: '2026-09-09T00:00:00.000Z' }),
    ];
    expect(meetingAttendance('o1', '2026-09-08', [], dup)).toMatchObject({ present: 1, absent: 0 });
  });

  it('adds up walk-ins, skipping meetings not held and honouring filters', () => {
    expect(walkInTotal(sessions)).toBe(9);
    expect(walkInTotal(sessions, { offeringIds: new Set(['o1']) })).toBe(4);
    expect(walkInTotal(sessions, { from: '2026-09-10' })).toBe(1);
  });
});

describe('attendanceChanges', () => {
  const existing = [
    mkAttendance('a1', 'p1', '2026-09-08', true),
    mkAttendance('a2', 'p2', '2026-09-08', true, { version: 3 }),
    mkAttendance('a3', 'p9', '2026-09-08', true),
    mkAttendance('a4', 'p1', '2026-09-15', false),
  ];
  it('inserts new marks, updates changed ones with their version, and leaves others alone', () => {
    const marks = new Map([['p1', true], ['p2', false], ['p3', true]]);
    const c = attendanceChanges('o1', '2026-09-08', marks, existing);
    expect(c.inserts).toEqual([{ offeringId: 'o1', date: '2026-09-08', personId: 'p3', present: true }]);
    expect(c.updates).toEqual([{ id: 'a2', present: false, expectedVersion: 3 }]);
    expect(c.unchanged).toBe(1);
  });
  it('writes nothing when the checklist matches what is saved', () => {
    const c = attendanceChanges('o1', '2026-09-15', new Map([['p1', false]]), existing);
    expect(c).toEqual({ inserts: [], updates: [], unchanged: 1 });
  });
});

describe('defaultMeetingDate', () => {
  const dates = ['2026-09-08', '2026-09-15', '2026-09-22'];
  it('opens today, else the next meeting, else the last one', () => {
    expect(defaultMeetingDate(dates, '2026-09-15')).toBe('2026-09-15');
    expect(defaultMeetingDate(dates, '2026-09-10')).toBe('2026-09-15');
    expect(defaultMeetingDate(dates, '2026-12-20')).toBe('2026-09-22');
    expect(defaultMeetingDate([], '2026-12-20')).toBeNull();
  });
});
