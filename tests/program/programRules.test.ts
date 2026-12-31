import { describe, expect, it } from 'vitest';
import type { CustomFieldDef, Enrollment, NumberingSeries, Offering, Payment, Person, Schedule, Term } from '../../src/core/model';
import { possibleDuplicatePeople, seatStats, undepositedChecks } from '../../src/pages/admin/dashboard/stats';
import { copiedOffering, numberInTerm, shiftSchedule, weeksBetweenTerms } from '../../src/pages/admin/offerings/copy';
import { customDraft, customFromDraft } from '../../src/pages/admin/offerings/customFields';
import {
  catalogPatchFromDraft, detailsChangeText, detailsDraft, detailsPatchFromDraft, draftFromOffering, newOfferingDraft, offeringFromDraft,
} from '../../src/pages/admin/offerings/formModel';
import { draftFromSchedule, emptyScheduleDraft, scheduleFromDraft } from '../../src/pages/admin/offerings/scheduleDraft';
import { datesText, seesOnlyOwnOfferings, visibleOfferings } from '../../src/pages/admin/offerings/shared';
import { addMonths, meetingsBetween, monthWeeks, visibleRange } from '../../src/pages/admin/schedule/calendar';
import { offering as offeringFactory, person as personFactory, term as termFactory } from '../helpers/factories';

const base = { createdAt: '', updatedAt: '', version: 1 };
const mkOffering = (over: Partial<Offering> & { id: string }): Offering => ({ ...base, ...offeringFactory(), ...over } as Offering);
const mkTerm = (over: Partial<Term> & { id: string }): Term => ({ ...base, ...termFactory(), ...over } as Term);

describe('schedule drafts', () => {
  const schedules: Schedule[] = [
    { kind: 'single', date: '2026-09-10', start: '14:00', end: '15:30' },
    { kind: 'weekly', firstDate: '2026-09-08', everyNWeeks: 2, count: null, until: '2026-11-03', skipDates: ['2026-09-22'], start: '10:00', end: null },
    { kind: 'monthly', firstDate: '2026-09-08', ordinal: -1, count: 5, until: null, skipDates: [], start: null, end: null },
    { kind: 'dates', dates: ['2026-10-05', '2026-10-01'], start: '18:00', end: '20:00' },
    { kind: 'tba' },
    { kind: 'tba', never: true },
  ];
  it('round-trips every kind of schedule', () => {
    for (const s of schedules) {
      const back = scheduleFromDraft(draftFromSchedule(s));
      expect(back.errors).toEqual({});
      expect(back.schedule).toEqual(s.kind === 'dates' ? { ...s, dates: ['2026-10-01', '2026-10-05'] } : s);
    }
  });
  it('explains what is missing or wrong', () => {
    expect(scheduleFromDraft(emptyScheduleDraft('single')).errors.date).toBe('Enter the date it takes place.');
    const weekly = { ...emptyScheduleDraft('weekly'), firstDate: '2026-09-08', everyNWeeks: '0', count: '' };
    expect(scheduleFromDraft(weekly).errors).toMatchObject({ everyNWeeks: expect.stringContaining('1 to 52'), count: expect.stringContaining('1 to 200') });
    const until = { ...emptyScheduleDraft('monthly'), firstDate: '2026-09-08', endMode: 'until' as const, until: '2026-09-01' };
    expect(scheduleFromDraft(until).errors.until).toBe('The last date is before the first meeting.');
    const times = { ...emptyScheduleDraft('single'), date: '2026-09-08', start: '11:00', end: '10:00' };
    expect(scheduleFromDraft(times).errors.end).toBe('The end time must be later than the start time.');
    expect(scheduleFromDraft({ ...times, start: '', end: '10:00' }).errors.start).toMatch(/Enter the start time/);
    expect(scheduleFromDraft(emptyScheduleDraft('dates')).errors.dates).toMatch(/Add at least one date/);
  });
});

describe('offering form rules', () => {
  const defs: CustomFieldDef[] = [
    { key: 'level', label: 'Level', entity: 'offering', type: 'choice', options: ['Beginner', 'Advanced'], required: true, order: 1 },
    { key: 'hours', label: 'Hours', entity: 'offering', type: 'number', order: 2 },
    { key: 'trip', label: 'Bus trip', entity: 'offering', type: 'yesno', order: 3 },
  ];
  const ctx = { customDefs: defs, offerings: [] as Offering[], existing: null };
  const filled = () => ({
    ...newOfferingDraft({ termId: 't1', kind: 'lecture', recurring: false, number: '105', customDefs: defs }),
    title: '  Stars Tonight ', fee: '20', memberFee: '15.50', doorPrice: '', capacity: '',
    schedule: { ...emptyScheduleDraft('single'), date: '2026-10-01' },
    custom: { level: 'Beginner', hours: '1.5', trip: true },
  });
  it('turns typed text into a record in cents, with blanks meaning "none"', () => {
    const { record } = offeringFromDraft(filled(), ctx);
    expect(record).toMatchObject({
      termId: 't1', number: '105', title: 'Stars Tonight', feeCents: 2000, memberFeeCents: 1550, doorPriceCents: null,
      presenterFeeCents: 0, otherCostCents: 0, capacity: null, status: 'draft', registrationCloses: undefined,
      custom: { level: 'Beginner', hours: 1.5, trip: true },
    });
  });
  it('reports every problem at once', () => {
    const d = { ...filled(), title: '', fee: 'abc', capacity: '0', imageUrl: 'javascript:alert(1)', closesMode: 'date' as const, closesOn: '', custom: { level: '', hours: 'x', trip: false } };
    const r = offeringFromDraft(d, ctx);
    expect(r.record).toBeNull();
    expect(Object.keys(r.errors).sort()).toEqual(['capacity', 'closesOn', 'fee', 'imageUrl', 'title']);
    expect(Object.keys(r.customErrors).sort()).toEqual(['hours', 'level']);
  });
  it('refuses a number used by another offering in the same term', () => {
    const other = mkOffering({ id: 'o', termId: 't1', number: '105', title: 'Moon Walk' });
    expect(offeringFromDraft(filled(), { ...ctx, offerings: [other] }).errors.number).toMatch(/already used by “Moon Walk”/);
    expect(offeringFromDraft(filled(), { ...ctx, offerings: [{ ...other, termId: 't2' }] }).errors.number).toBeUndefined();
  });
  it('keeps the closing-date choice and values of hidden custom fields', () => {
    const o = mkOffering({ id: 'o', registrationCloses: null, custom: { secret: 'kept', level: 'Advanced' } });
    const d = draftFromOffering(o, defs.slice(0, 1));
    expect(d.closesMode).toBe('none');
    expect(offeringFromDraft(d, { ...ctx, customDefs: defs.slice(0, 1), existing: o }).record?.custom).toEqual({ secret: 'kept', level: 'Advanced' });
    expect(draftFromOffering({ ...o, registrationCloses: '2026-09-01' }, []).closesMode).toBe('date');
  });
  it('the catalog-only change holds only the catalog boxes that changed', () => {
    const o = mkOffering({ id: 'o', title: 'Watercolr Basics', subtitle: undefined, imageCredit: '', catalogOrder: undefined, featured: false });
    const d = draftFromOffering(o, []);
    expect(catalogPatchFromDraft(d, o)).toEqual({ patch: {}, errors: {} });
    const r = catalogPatchFromDraft({ ...d, title: ' Watercolor Basics ', imageCredit: 'Photo: Sample Studio', catalogOrder: '2', featured: true }, o);
    expect(r.patch).toEqual({ title: 'Watercolor Basics', imageCredit: 'Photo: Sample Studio', catalogOrder: 2, featured: true });
    const bad = catalogPatchFromDraft({ ...d, title: ' ', imageUrl: 'javascript:alert(1)', catalogOrder: 'first' }, o);
    expect(bad.patch).toBeNull();
    expect(Object.keys(bad.errors).sort()).toEqual(['catalogOrder', 'imageUrl', 'title']);
  });
  it('the details change holds only the prices, dates, size and number that changed', () => {
    const o = mkOffering({
      id: 'o', termId: 't1', number: '105', capacity: 20, feeCents: 8500, memberFeeCents: null, doorPriceCents: null,
      schedule: { kind: 'single', date: '2026-10-01', start: '10:00', end: '12:00' },
    });
    const d = detailsDraft(o);
    expect(detailsPatchFromDraft(d, o, [o])).toEqual({ patch: {}, errors: {}, scheduleErrors: {} });
    // The same values typed another way are not a change.
    expect(detailsPatchFromDraft({ ...d, number: ' 105 ', fee: '85', capacity: ' 20 ' }, o, [o]).patch).toEqual({});
    const r = detailsPatchFromDraft({ ...d, number: '106', fee: '95', memberFee: '80', capacity: '', schedule: { ...d.schedule, date: '2026-10-08' } }, o, [o]);
    expect(r.patch).toEqual({
      number: '106', feeCents: 9500, memberFeeCents: 8000, capacity: null,
      schedule: { kind: 'single', date: '2026-10-08', start: '10:00', end: '12:00' },
    });
    expect(detailsChangeText(o, r.patch!)).toBe(
      'number from 105 to 106; dates and times; class size from 20 to no limit; fee from $85.00 to $95.00; member fee from none to $80.00');
    expect(detailsChangeText(o, {})).toBe('');
  });
  it('the details change is refused for a bad value, but an old problem in an untouched box does not block it', () => {
    const o = mkOffering({ id: 'o', termId: 't1', number: '105', capacity: 20 });
    const twin = mkOffering({ id: 'twin', termId: 't1', number: '105', title: 'Moon Walk' });
    const other = mkOffering({ id: 'other', termId: 't1', number: '107', title: 'Star Walk' });
    const d = detailsDraft(o);
    const bad = detailsPatchFromDraft({ ...d, number: '107', fee: '', memberFee: 'abc', capacity: '0', schedule: { ...d.schedule, kind: 'single', date: '' } }, o, [o, twin, other]);
    expect(bad.patch).toBeNull();
    expect(Object.keys(bad.errors).sort()).toEqual(['capacity', 'fee', 'memberFee', 'number']);
    expect(bad.errors.number).toMatch(/already used by “Star Walk”/);
    expect(Object.keys(bad.scheduleErrors)).toEqual(['date']);
    // Two offerings already share number 105; the fee can still be corrected.
    expect(detailsPatchFromDraft({ ...d, fee: '12' }, o, [o, twin]).patch).toEqual({ feeCents: 1200 });
  });
  it('custom yes/no fields start unticked', () => {
    expect(customDraft(defs, undefined)).toEqual({ level: '', hours: '', trip: false });
    expect(customFromDraft(defs, { level: 'Advanced', hours: '', trip: false }, {}).values).toEqual({ level: 'Advanced', hours: null, trip: false });
  });
});

describe('copying to another term', () => {
  const fall = mkTerm({ id: 'f', sequence: 1, startDate: '2026-09-01' });
  const spring = mkTerm({ id: 's', sequence: 2, startDate: '2027-01-12' });
  it('moves dates by whole weeks so weekdays stay the same, dropping old holidays', () => {
    expect(weeksBetweenTerms(fall, spring)).toBe(19);
    expect(weeksBetweenTerms(fall, { ...spring, startDate: null })).toBeNull();
    const weekly: Schedule = { kind: 'weekly', firstDate: '2026-09-08', everyNWeeks: 1, count: 6, until: null, skipDates: ['2026-09-22'], start: '10:00', end: '12:00' };
    expect(shiftSchedule(weekly, 19)).toEqual({ ...weekly, firstDate: '2027-01-19', skipDates: [] });
    expect(shiftSchedule({ kind: 'dates', dates: ['2026-09-10'], start: null, end: null }, 1)).toMatchObject({ dates: ['2026-09-17'] });
  });
  it('numbers the copy from the target term\'s series', () => {
    const series: NumberingSeries = { ...base, id: 'x', name: 'Events', pattern: '{term.seq}{n:00}', start: 0, end: 35, kinds: [], perTerm: true, active: true };
    const src = mkOffering({ id: 'a', termId: 'f', number: '105' });
    const taken = mkOffering({ id: 'b', termId: 's', number: '200' });
    expect(numberInTerm(src, spring, [series], [src, taken])).toBe('201');
    expect(numberInTerm(src, spring, [], [src])).toBe('105');
    expect(numberInTerm(src, spring, [], [src, { ...taken, number: '105' }])).toBe('');
  });
  it('makes a draft without the old closing date', () => {
    const src = mkOffering({ id: 'a', status: 'published', registrationCloses: '2026-09-01' });
    const copy = copiedOffering(src, 's', '201', { kind: 'tba' });
    expect(copy).toMatchObject({ termId: 's', number: '201', status: 'draft', schedule: { kind: 'tba' } });
    expect('registrationCloses' in copy).toBe(false);
    expect('id' in copy || 'version' in copy).toBe(false);
  });
});

describe('who sees which offerings', () => {
  const user = (roles: string[], presenterId: string | null = null) =>
    ({ userId: 'u', email: '', displayName: '', roles, presenterId }) as Parameters<typeof seesOnlyOwnOfferings>[0];
  it('limits presenters to their own offerings unless another role shows them all', () => {
    expect(seesOnlyOwnOfferings(user(['presenter'], 'p1'))).toBe(true);
    expect(seesOnlyOwnOfferings(user(['presenter', 'registrar'], 'p1'))).toBe(false);
    expect(seesOnlyOwnOfferings(user(['admin']))).toBe(false);
    const offs = [mkOffering({ id: 'a', presenterIds: ['p1'] }), mkOffering({ id: 'b', presenterIds: ['p2'] })];
    expect(visibleOfferings(offs, user(['presenter'], 'p1')).map(o => o.id)).toEqual(['a']);
    expect(visibleOfferings(offs, user(['presenter']))).toEqual([]);
  });
  it('describes date spans', () => {
    expect(datesText(mkOffering({ id: 'a' }))).toBe('Sep 8 – Oct 13, 2026');
    expect(datesText(mkOffering({ id: 'a', schedule: { kind: 'tba' } }))).toBe('Dates to be announced');
    expect(datesText(mkOffering({ id: 'a', schedule: { kind: 'tba', never: true } }))).toBe('No meetings');
    expect(datesText(mkOffering({ id: 'a', schedule: { kind: 'dates', dates: ['2026-12-30', '2027-01-06'], start: null, end: null } }))).toBe('Dec 30, 2026 – Jan 6, 2027');
  });
});

describe('dashboard figures', () => {
  const enr = (offeringId: string, status: Enrollment['status']): Enrollment =>
    ({ ...base, id: `${offeringId}-${Math.random()}`, registrationId: null, personId: 'p', offeringId, priceCents: 0, status, waitlistPosition: null, custom: {} });
  it('counts seats, full offerings and waiting lists among published offerings', () => {
    const offs = [
      mkOffering({ id: 'a', capacity: 2 }), mkOffering({ id: 'b', capacity: 10 }), mkOffering({ id: 'c', capacity: null }),
      mkOffering({ id: 'd', capacity: 5, status: 'draft' }),
    ];
    const s = seatStats(offs, [enr('a', 'enrolled'), enr('a', 'enrolled'), enr('a', 'waitlisted'), enr('b', 'enrolled'), enr('c', 'enrolled'), enr('d', 'enrolled'), enr('b', 'cancelled')]);
    expect(s).toEqual({ filled: 3, capacity: 12, enrolledNoLimit: 1, full: 1, withWaitlist: 1, waitlisted: 1 });
  });
  it('finds checks not yet deposited', () => {
    const pay = (over: Partial<Payment>): Payment => ({ ...base, id: Math.random().toString(), personId: null, registrationId: null, offeringId: null, termId: null, kind: 'registration', method: 'check', amountCents: 1000, receivedOn: '2026-09-01', batchId: null, recordedByUserId: null, ...over });
    expect(undepositedChecks([pay({}), pay({ batchId: 'b' }), pay({ method: 'cash' }), pay({ amountCents: -500, kind: 'refund' }), pay({ amountCents: 2500 })]))
      .toEqual({ count: 2, totalCents: 3500 });
  });
  it('counts people who may be entered twice, never the merged-away ones', () => {
    const p = (id: string, over: Partial<Person>): Person => ({ ...base, ...personFactory(), id, ...over } as Person);
    const people = [
      p('1', { firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', phone: '555-0101' }),
      p('2', { firstName: 'Ann', lastName: 'Lee', email: 'ann.lee@example.org', phone: '555-0102' }), // same name only
      p('3', { firstName: 'Bo', lastName: 'Ray', email: 'bo@example.org', phone: '555-0103' }),
      p('4', { firstName: 'Bob', lastName: 'Ray', email: 'bo@example.org', phone: '555-0104' }), // same email
      p('5', { firstName: 'Cy', lastName: 'Fox', email: 'cy@example.org', phone: '555-0105' }),
      p('6', { firstName: 'Cy', lastName: 'Fox', email: 'cy@example.org', phone: '555-0106' }), // the same person twice: should be merged
      p('7', { firstName: 'Ann', lastName: 'Lee', email: 'x@example.org', phone: '555-0107', mergedIntoId: '1' }),
    ];
    expect(possibleDuplicatePeople(people)).toBe(6);
    expect(possibleDuplicatePeople(people.slice(2, 4))).toBe(2);
    expect(possibleDuplicatePeople([people[0], people[2], people[4]])).toBe(0);
  });
});

describe('calendar', () => {
  it('adds months, keeping the day where it exists', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-01-15', -2)).toBe('2025-11-15');
  });
  it('covers whole weeks for a month and for a week', () => {
    expect(visibleRange('week', '2026-09-09', 1)).toEqual({ from: '2026-09-07', to: '2026-09-13' });
    const weeks = monthWeeks('2026-09-15', 0);
    expect(weeks[0][0]).toBe('2026-08-30');
    expect(weeks[weeks.length - 1][6]).toBe('2026-10-03');
    expect(weeks.every(w => w.length === 7)).toBe(true);
  });
  it('lists drafts only when asked, never cancelled offerings', () => {
    const one = (id: string, status: Offering['status']) => mkOffering({ id, title: id, status, schedule: { kind: 'single', date: '2026-09-09', start: '10:00', end: null } });
    const offs = [one('pub', 'published'), one('dr', 'draft'), one('can', 'cancelled')];
    expect(meetingsBetween(offs, '2026-09-06', '2026-09-12', false).map(m => m.offering.id)).toEqual(['pub']);
    expect(meetingsBetween(offs, '2026-09-06', '2026-09-12', true).map(m => m.offering.id)).toEqual(['dr', 'pub']);
  });
});
