import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../src/core/defaults';
import { closingDate, registrationWindow } from '../../src/core/deadlines';
import type { NumberingSeries, Offering, Schedule, Term } from '../../src/core/model';
import { formatNumber, nextNumber, numberTaken, seriesForKind, validatePattern } from '../../src/core/numbering';
import {
  describeSchedule, nthWeekdayOfMonth, sessionDates, sessionsBetween, weekContaining, weekdayOf,
} from '../../src/core/schedule';
import { offering as offeringFactory, term as termFactory } from '../helpers/factories';

const rec = { id: 'x', createdAt: '', updatedAt: '', version: 1 };
const mkOffering = (over: Partial<Offering> = {}): Offering => ({ ...rec, ...offeringFactory(), ...over } as Offering);
const mkTerm = (over: Partial<Term> = {}): Term => ({ ...rec, ...termFactory(), ...over } as Term);

describe('schedule', () => {
  it('weekly: count meetings, holidays skipped do not use up a meeting', () => {
    const s: Schedule = { kind: 'weekly', firstDate: '2026-11-03', everyNWeeks: 1, count: 4, until: null, skipDates: ['2026-11-24'], start: '10:00', end: '11:00' };
    expect(sessionDates(s)).toEqual(['2026-11-03', '2026-11-10', '2026-11-17', '2026-12-01']);
  });
  it('weekly: every other week until a date', () => {
    const s: Schedule = { kind: 'weekly', firstDate: '2026-01-05', everyNWeeks: 2, count: null, until: '2026-02-16', skipDates: [], start: null, end: null };
    expect(sessionDates(s)).toEqual(['2026-01-05', '2026-01-19', '2026-02-02', '2026-02-16']);
  });
  it('monthly: second Tuesday and last Friday', () => {
    expect(nthWeekdayOfMonth(2026, 9, 2, 2)).toBe('2026-09-08');
    expect(nthWeekdayOfMonth(2026, 10, 5, -1)).toBe('2026-10-30');
    const s: Schedule = { kind: 'monthly', firstDate: '2026-09-08', ordinal: 2, count: 3, until: null, skipDates: [], start: '13:00', end: '14:30' };
    expect(sessionDates(s)).toEqual(['2026-09-08', '2026-10-13', '2026-11-10']);
    expect(sessionDates(s).every(d => weekdayOf(d) === 2)).toBe(true);
  });
  it('crosses daylight-saving changes without shifting days', () => {
    const s: Schedule = { kind: 'weekly', firstDate: '2026-10-27', everyNWeeks: 1, count: 3, until: null, skipDates: [], start: null, end: null };
    expect(sessionDates(s)).toEqual(['2026-10-27', '2026-11-03', '2026-11-10']);
  });
  it('lists this week\'s meetings of one-offs and repeating courses, published only', () => {
    const week = weekContaining('2026-09-09', 0);
    expect(week).toEqual({ start: '2026-09-06', end: '2026-09-12' });
    const course = mkOffering({ id: 'c', title: 'Course' });
    const lecture = mkOffering({ id: 'l', title: 'Lecture', schedule: { kind: 'single', date: '2026-09-10', start: '09:00', end: '10:00' } });
    const draft = mkOffering({ id: 'd', status: 'draft', schedule: { kind: 'single', date: '2026-09-10', start: null, end: null } });
    const got = sessionsBetween([course, lecture, draft], week.start, week.end).map(s => `${s.date} ${s.offering.id}`);
    expect(got).toEqual(['2026-09-08 c', '2026-09-10 l']);
  });
  it('describes schedules in plain language', () => {
    expect(describeSchedule(offeringFactory().schedule)).toBe('Tuesdays, 10:00 AM–12:00 PM, 6 meetings from Sep 8, 2026');
    expect(describeSchedule({ kind: 'tba' })).toBe('Dates to be announced');
  });
});

describe('deadlines', () => {
  const settings = defaultSettings();
  const o = mkOffering(); // first meeting 2026-09-08, six weekly meetings
  it('no deadline mode: open until the last meeting', () => {
    expect(registrationWindow(o, null, settings, '2026-09-20').status).toBe('open');
    expect(registrationWindow(o, null, settings, '2026-10-14').status).toBe('ended');
  });
  it('term deadline, with and without late registration', () => {
    const s = { ...settings, registration: { ...settings.registration, deadlineMode: 'term' as const, allowLateRegistration: false } };
    const t = mkTerm({ registrationCloses: '2026-09-01' });
    expect(registrationWindow(o, t, s, '2026-09-01').status).toBe('open');
    expect(registrationWindow(o, t, s, '2026-09-02').status).toBe('closed');
    const late = { ...s, registration: { ...s.registration, allowLateRegistration: true, lateFeeCents: 1000 } };
    const w = registrationWindow(o, t, late, '2026-09-02');
    expect([w.status, w.canRegister, w.lateFeeCents]).toEqual(['late', true, 1000]);
    expect(registrationWindow(o, mkTerm({ registrationCloses: null }), s, '2026-09-05').status).toBe('open');
  });
  it('per-offering deadline counts back from the first meeting; the offering can override', () => {
    const s = { ...settings, registration: { ...settings.registration, deadlineMode: 'per-offering' as const, daysBeforeFirstSession: 3 } };
    expect(closingDate(o, null, s)).toBe('2026-09-05');
    expect(closingDate({ ...o, registrationCloses: null }, null, s)).toBeNull();
    expect(closingDate({ ...o, registrationCloses: '2026-08-01' }, null, s)).toBe('2026-08-01');
  });
  it('not yet open, and not offered', () => {
    expect(registrationWindow(o, mkTerm({ registrationOpens: '2026-08-01' }), settings, '2026-07-31').status).toBe('not-yet-open');
    expect(registrationWindow({ ...o, status: 'cancelled' }, null, settings, '2026-08-01').canRegister).toBe(false);
  });
});

describe('numbering', () => {
  const series = (over: Partial<NumberingSeries>): NumberingSeries => ({
    ...rec, name: 's', pattern: '{term.seq}{n:00}', start: 0, end: 35, kinds: [], perTerm: true, active: true, ...over,
  });
  const t1 = mkTerm({ sequence: 1, code: 'F26', startDate: '2026-09-01' });
  const t2 = mkTerm({ sequence: 2, code: 'S27', startDate: '2027-01-15' });
  it('reproduces the 100–135 / 150–160 then 200–235 / 250–260 scheme', () => {
    const events = series({ start: 0, end: 35, kinds: ['lecture'] });
    const courses = series({ start: 50, end: 60, kinds: ['course'] });
    expect(formatNumber(events, t1, 0)).toBe('100');
    expect(formatNumber(events, t1, 35)).toBe('135');
    expect(formatNumber(courses, t1, 50)).toBe('150');
    expect(formatNumber(events, t2, 1)).toBe('201');
    expect(formatNumber(courses, t2, 60)).toBe('260');
  });
  it('supports any scheme', () => {
    expect(formatNumber(series({ pattern: '{term.code}-{n}' }), t1, 7)).toBe('F26-7');
    expect(formatNumber(series({ pattern: 'ART-{n:000}' }), null, 5)).toBe('ART-005');
    expect(formatNumber(series({ pattern: '{yy}.{n}' }), t2, 3)).toBe('27.3');
    expect(validatePattern('{term.seq}')).toMatch(/must include \{n\}/);
    expect(validatePattern('{bogus}{n}')).toMatch(/Unknown part/);
    expect(validatePattern('{n:00}')).toBeNull();
  });
  it('suggests the next free number and detects taken numbers', () => {
    const s = series({ start: 50, end: 52 });
    expect(nextNumber(s, t1, ['150', '151'])).toBe('152');
    expect(nextNumber(s, t1, ['150', '151', '152'])).toBeNull();
    const offs = [mkOffering({ id: 'a', number: '150', termId: 't1' })];
    expect(numberTaken('150', 't1', offs)).toBe(true);
    expect(numberTaken('150', 't2', offs)).toBe(false);
    expect(numberTaken('150', 't1', offs, 'a')).toBe(false);
  });
  it('picks a series by offering kind, falling back to an any-kind series', () => {
    const a = series({ id: 'a', kinds: ['course'] });
    const b = series({ id: 'b', kinds: [] });
    expect(seriesForKind('course', [b, a])?.id).toBe('a');
    expect(seriesForKind('lecture', [a, b])?.id).toBe('b');
  });
});
