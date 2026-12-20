import { describe, expect, it } from 'vitest';
import type { Offering, Person, Presenter, SessionLog, Venue } from '../../src/core/model';
import { DEFAULT_OFFERING_KINDS } from '../../src/core/defaults';
import {
  buildWeeklyEmail, dayHeading, defaultEmailWeek, escapeHtml, mailtoHref, weekLabel, weeklyRecipients,
} from '../../src/core/weekly';
import { offering as offeringFactory, person as personFactory, presenter as presenterFactory } from '../helpers/factories';

const base = (id: string) => ({ id, createdAt: '2026-08-01T00:00:00.000Z', updatedAt: '2026-08-01T00:00:00.000Z', version: 1 });
const mkOffering = (id: string, over: Partial<Offering> = {}): Offering => ({ ...base(id), ...offeringFactory(), ...over } as Offering);
const mkPerson = (id: string, over: Partial<Person> = {}): Person => ({ ...base(id), ...personFactory(), ...over } as Person);

const ORG = { name: 'Example Lifelong Learning', phone: '5555550100', email: 'office@example.org' };
const presenters: Presenter[] = [{ ...base('pr1'), ...presenterFactory({ name: 'Dr. Robin Example' }) } as Presenter];
const venues: Venue[] = [{ ...base('v1'), name: 'Main Library', room: 'Room 2', capacity: null, active: true }];

describe('which week', () => {
  // 2026-12-20 is a Sunday.
  it('Sunday email, Sunday weeks: the week starting on the next Sunday (today counts)', () => {
    expect(defaultEmailWeek('2026-12-20', 0, 0)).toEqual({ start: '2026-12-20', end: '2026-12-26' });
    expect(defaultEmailWeek('2026-12-16', 0, 0)).toEqual({ start: '2026-12-20', end: '2026-12-26' });
  });
  it('Sunday email, Monday weeks: the week starting the day after the email', () => {
    expect(defaultEmailWeek('2026-12-16', 0, 1)).toEqual({ start: '2026-12-21', end: '2026-12-27' });
  });
  it('Friday email, Sunday weeks: the following Sunday to Saturday', () => {
    expect(defaultEmailWeek('2026-12-16', 5, 0)).toEqual({ start: '2026-12-20', end: '2026-12-26' });
  });
  it('labels weeks in words', () => {
    expect(weekLabel({ start: '2026-09-06', end: '2026-09-12' })).toBe('Sep 6–12, 2026');
    expect(weekLabel({ start: '2026-09-27', end: '2026-10-03' })).toBe('Sep 27 – Oct 3, 2026');
    expect(weekLabel({ start: '2026-12-27', end: '2027-01-02' })).toBe('Dec 27, 2026 – Jan 2, 2027');
    expect(dayHeading('2026-09-08')).toBe('Tuesday, September 8');
  });
});

describe('buildWeeklyEmail', () => {
  const week = { start: '2026-09-13', end: '2026-09-19' };
  const course = mkOffering('c1', {
    number: '101', title: 'Painting for Beginners', presenterIds: ['pr1'], venueId: 'v1',
    schedule: { kind: 'weekly', firstDate: '2026-09-01', everyNWeeks: 1, count: 6, until: null, skipDates: ['2026-09-08'], start: '10:00', end: '12:00' },
  });
  const twice = mkOffering('c2', {
    number: '102', title: 'Tai Chi',
    schedule: { kind: 'dates', dates: ['2026-09-14', '2026-09-17'], start: '09:00', end: null },
  });
  const lecture = mkOffering('l1', {
    number: '201', title: 'History of the Canal', kind: 'lecture', locationNote: 'Use the side door',
    schedule: { kind: 'single', date: '2026-09-16', start: '14:00', end: '15:30' },
  });
  const cancelled = mkOffering('x1', { title: 'Cancelled Talk', status: 'cancelled', schedule: { kind: 'single', date: '2026-09-16', start: '10:00', end: null } });
  const draft = mkOffering('d1', { title: 'Draft Talk', status: 'draft', schedule: { kind: 'single', date: '2026-09-16', start: '10:00', end: null } });
  const nextWeek = mkOffering('n1', { title: 'Next Week Talk', schedule: { kind: 'single', date: '2026-09-21', start: '10:00', end: null } });
  const all = [course, twice, lecture, cancelled, draft, nextWeek];

  it('lists every meeting that week, including each meeting of a repeating course, and leaves out cancelled and draft offerings', () => {
    const e = buildWeeklyEmail({ org: ORG, offeringKinds: DEFAULT_OFFERING_KINDS, week, offerings: all, presenters, venues });
    expect(e.days.map(d => d.heading)).toEqual(['Monday, September 14', 'Tuesday, September 15', 'Wednesday, September 16', 'Thursday, September 17']);
    expect(e.days.flatMap(d => d.items.map(i => i.title))).toEqual(['Tai Chi', 'Painting for Beginners', 'History of the Canal', 'Tai Chi']);
    expect(e.meetingCount).toBe(4);
    expect(e.offeringIds.sort()).toEqual(['c1', 'c2', 'l1']);
    expect(e.text).not.toContain('Cancelled Talk');
    expect(e.text).not.toContain('Draft Talk');
    expect(e.text).not.toContain('Next Week Talk');
  });

  it('numbers meetings of repeating courses, counting the holiday skip correctly', () => {
    const e = buildWeeklyEmail({ org: ORG, week, offerings: [course], presenters, venues });
    const item = e.days[0].items[0];
    // Sep 1, (Sep 8 skipped), Sep 15 is the 2nd of 6 meetings.
    expect(item).toMatchObject({ date: '2026-09-15', meetingNumber: 2, meetingCount: 6, number: '101' });
    expect(item.timeText).toBe('10:00 AM–12:00 PM');
    expect(item.venueText).toBe('Main Library, Room 2');
    expect(item.presenterNames).toEqual(['Dr. Robin Example']);
    expect(e.text).toContain('• 101  Painting for Beginners (meeting 2 of 6)');
    expect(e.text).toContain('  10:00 AM–12:00 PM · Main Library, Room 2');
    expect(e.text).toContain('  With Dr. Robin Example');
  });

  it('lists nothing on a skipped holiday', () => {
    const e = buildWeeklyEmail({ org: ORG, week: { start: '2026-09-06', end: '2026-09-12' }, offerings: [course] });
    expect(e.days).toEqual([]);
    expect(e.text).toContain('Nothing is scheduled this week.');
  });

  it('marks a single meeting staff logged as not held', () => {
    const log: SessionLog = { ...base('s1'), offeringId: 'c2', date: '2026-09-14', held: false, walkInCount: 0, recordedByUserId: null };
    const e = buildWeeklyEmail({ org: ORG, week, offerings: [twice], sessions: [log] });
    expect(e.days[0].items[0].cancelled).toBe(true);
    expect(e.meetingCount).toBe(1);
    expect(e.text).toContain('Tai Chi (meeting 1 of 2) — CANCELLED');
    expect(e.html).toContain('Cancelled: this meeting will not take place.');
  });

  it('writes the subject and how to register', () => {
    const e = buildWeeklyEmail({ org: { ...ORG, shortName: 'ELL' }, week, offerings: all, registerUrl: 'https://school.example.org/#/register' });
    expect(e.subject).toBe('This week at ELL: Sep 13–19, 2026');
    expect(e.text).toContain('To register, go to https://school.example.org/#/register or call (555) 555-0100.');
    expect(e.html).toContain('<a href="https://school.example.org/#/register"');
    const noWeb = buildWeeklyEmail({ org: ORG, week, offerings: all, registerUrl: null });
    expect(noWeb.text).toContain('To register, call (555) 555-0100.');
    expect(noWeb.text).not.toContain('http');
  });

  it('includes the staff note and escapes everything in the HTML version', () => {
    const tricky = mkOffering('t1', { title: 'Art <script>alert(1)</script> & "Craft"', schedule: { kind: 'single', date: '2026-09-15', start: null, end: null } });
    const e = buildWeeklyEmail({ org: { name: 'A & B <School>' }, week, offerings: [tricky], intro: 'Snow day <b>maybe</b>' });
    expect(e.html).not.toContain('<script>');
    expect(e.html).toContain('Art &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Craft&quot;');
    expect(e.html).toContain('A &amp; B &lt;School&gt;');
    expect(e.html).toContain('Snow day &lt;b&gt;maybe&lt;/b&gt;');
    expect(e.text).toContain('Snow day <b>maybe</b>');
    expect(escapeHtml(`'`)).toBe('&#39;');
  });
});

describe('weeklyRecipients', () => {
  const people = [
    mkPerson('1', { firstName: 'Ann', lastName: 'Able', email: 'ann@example.org' }),
    mkPerson('2', { firstName: 'Ben', lastName: 'Able', email: 'ANN@example.org ' }),
    mkPerson('3', { firstName: 'Cal', lastName: 'Cole', email: 'cal@example.org', contactPrefs: { email: false, sms: true, mail: true } }),
    mkPerson('4', { firstName: 'Dee', lastName: 'Dunn', email: '' }),
    mkPerson('5', { firstName: 'Eve', lastName: 'Ernst', email: 'not-an-address' }),
    mkPerson('6', { firstName: 'Fay', lastName: 'Fox', email: 'fay@example.org', mergedIntoId: '7' }),
    mkPerson('7', { firstName: 'Fay', lastName: 'Fox', email: 'fay@example.org' }),
  ];
  it('keeps people with a usable address who allow email, one copy per address', () => {
    const r = weeklyRecipients(people);
    expect(r.recipients.map(x => x.email)).toEqual(['ann@example.org', 'fay@example.org']);
    expect(r.recipients[0].sharedWith).toEqual(['Ben Able']);
    expect(r.skipped).toEqual({ optedOut: 1, noEmail: 1, invalidEmail: 1, merged: 1 });
  });
});

describe('mailtoHref', () => {
  it('puts every address in BCC with the subject and text', () => {
    const href = mailtoHref(['a@example.org', 'b+x@example.org', 'bad'], 'This week', 'Line 1\nLine 2')!;
    expect(href).toBe('mailto:?bcc=a@example.org,b%2Bx@example.org&subject=This%20week&body=Line%201%0D%0ALine%202');
  });
  it('gives up (null) when the link would be too long or has nobody', () => {
    const many = Array.from({ length: 200 }, (_, i) => `person${i}@example.org`);
    expect(mailtoHref(many, 's', 'b')).toBeNull();
    expect(mailtoHref([], 's', 'b')).toBeNull();
  });
});
