import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryStore } from '../../src/core/memoryStore';
import { SETTINGS_ID } from '../../src/core/model';
import { samePerson } from '../../src/core/people';
import type { DataStore } from '../../src/core/store';
import { courses as v1Courses, students as v1Students } from '../fixtures/v1SampleData';
import { IndexedDbStore } from '../../src/storage/browser/IndexedDbStore';
import {
  LEGACY_COURSES, LEGACY_DIRECTORY, LEGACY_KEYS, hasLegacyV1Data, importLegacyV1, parseTimeRange,
} from '../../src/storage/legacyV1';

const t = (day: number, hour = 12) => Date.UTC(2025, 7, day, hour);

/** What Schola 1.x would have left in localStorage. All people are fictional. */
function fixture() {
  return {
    [LEGACY_KEYS.registrations]: [
      { id: 'reg-1', mode: 'online', studentName: 'Pat Example', email: 'pat.one@example.org', phone: '555-0101', courseIds: ['GD-01', 'WM-02'], expectedAmount: 160, amountEnclosed: 160, paymentMethod: 'card', recordedAt: t(1), confirmationSent: true },
      // A different person with the same name: different email and phone.
      { id: 'reg-2', mode: 'paper', studentName: 'Pat  Example', email: 'pat.two@example.org', phone: '555-0102', street: '12 Birch Lane', city: 'Fairview', courseIds: ['AR-04', 'GD-01'], expectedAmount: 195, amountEnclosed: 195, paymentMethod: 'check', checkNumber: '1001', recordedAt: t(2), confirmationSent: false },
      // The first Pat again (same email, new phone): the same person.
      { id: 'reg-3', mode: 'paper', studentName: 'pat example', email: 'PAT.ONE@example.org', phone: '555-0199', courseIds: ['HS-03'], expectedAmount: 65, amountEnclosed: 65, paymentMethod: 'check', checkNumber: '1002', recordedAt: t(3), confirmationSent: false },
      // Also listed in the 1.x sample directory (same name and email as sample member 1).
      { id: 'reg-4', mode: 'online', studentName: 'Margaret Yates', email: 'myates@example.com', phone: '', courseIds: ['WM-02'], expectedAmount: 85, amountEnclosed: 85, paymentMethod: 'cash', recordedAt: t(4), confirmationSent: false },
      { id: 'reg-5', mode: 'paper', studentName: 'Lee Nocontact', email: '', phone: '', courseIds: ['MU-05'], expectedAmount: 70, amountEnclosed: 0, paymentMethod: 'none', recordedAt: t(5), confirmationSent: false },
      { id: 'reg-6', mode: 'paper', studentName: '   ', email: 'blank@example.org', phone: '', courseIds: ['GD-01'], expectedAmount: 75, amountEnclosed: 0, recordedAt: t(6), confirmationSent: false },
      { id: 'reg-7', mode: 'online', studentName: 'Robin Sample', email: 'robin@example.org', phone: '555-0107', courseIds: ['ZZ-99', 'GD-01'], expectedAmount: 75, amountEnclosed: 75, paymentMethod: 'cash', recordedAt: t(7), confirmationSent: false },
      // The first Pat signs up for GD-01 a second time.
      { id: 'reg-8', mode: 'online', studentName: 'Pat Example', email: 'pat.one@example.org', phone: '', courseIds: ['GD-01'], expectedAmount: 75, amountEnclosed: 0, recordedAt: t(8), confirmationSent: false },
    ],
    [LEGACY_KEYS.batches]: [
      { id: 'batch-1', label: 'August deposit', preparedBy: 'Jo Treasurer', preparedAt: t(10), notes: 'Two checks', registrationIds: ['reg-2', 'reg-3', 'reg-missing'] },
    ],
    [LEGACY_KEYS.attendance]: [
      { id: 'att-old', courseId: 'GD-01', sessionDate: '2025-09-02', registeredPresent: 0, registeredEnrolled: 3, doorCount: 0, doorRevenue: 0, donations: 0, presentKeys: [], recordedAt: t(20) },
      { id: 'att-1', courseId: 'GD-01', sessionDate: '2025-09-02', registeredPresent: 2, registeredEnrolled: 3, doorCount: 2, doorRevenue: 30, donations: 5, notes: 'Projector worked.', presentKeys: ['r-pat example', 'r-pat example~reg-2'], recordedAt: t(21) },
      { id: 'att-2', courseId: 'WM-02', sessionDate: '2025-09-03', registeredPresent: 2, registeredEnrolled: 9, doorCount: 0, doorRevenue: 0, donations: 0, presentKeys: ['s-1', 's-2', 'r-pat example'], recordedAt: t(22) },
      { id: 'att-3', courseId: 'AR-04', sessionDate: '2025-09-01', registeredPresent: 3, registeredEnrolled: 9, doorCount: 1, doorRevenue: 0, donations: 0, recordedAt: t(23) },
      { id: 'att-4', courseId: 'XX-00', sessionDate: '2025-09-01', registeredPresent: 1, registeredEnrolled: 1, doorCount: 0, doorRevenue: 0, donations: 0, recordedAt: t(24) },
    ],
    [LEGACY_KEYS.contacts]: [
      { id: 'con-1', name: 'Dana Walkin', email: 'dana@example.org', phone: '555-0150', notes: 'Pays at the door' },
      { id: 'con-2', name: 'Pat Example', email: 'pat.one@example.org', phone: '' },
      { id: 'con-3', name: '', email: 'nobody@example.org', phone: '' },
    ],
    [LEGACY_KEYS.reminderLog]: [
      { id: 'rem-1', weekStart: '2025-08-31', courseIds: ['GD-01', 'NOPE'], recipientCount: 12, sentAt: t(30), channel: 'both' },
    ],
    [LEGACY_KEYS.overrides]: { 'GD-01': { description: 'Changed in 1.x.', doorPrice: 20, weeks: 9 } },
  };
}

function seedLocalStorage(data: Record<string, unknown>) {
  localStorage.clear();
  for (const [k, v] of Object.entries(data)) localStorage.setItem(k, JSON.stringify(v));
}

function snapshotLocalStorage(): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    out[k] = localStorage.getItem(k);
  }
  return out;
}

const peopleNamed = async (store: DataStore, first: string, last: string) =>
  (await store.collection('people').list()).filter(p => p.firstName === first && p.lastName === last);

beforeEach(() => localStorage.clear());

describe('the copied 1.x catalog', () => {
  it('matches the Schola 1.x sample data exactly', () => {
    expect(LEGACY_COURSES.map(c => ({ ...c }))).toEqual(v1Courses.map(({ enrolled: _e, ...c }) => c));
    expect(LEGACY_DIRECTORY).toEqual(v1Students.map(s => ({ id: s.id, name: s.name, email: s.email, phone: s.phone, courses: s.enrolledCourses })));
  });
  it('reads 1.x times', () => {
    expect(parseTimeRange('6:00 PM – 8:00 PM')).toEqual({ start: '18:00', end: '20:00' });
    expect(parseTimeRange('9:00 AM – 11:30 AM')).toEqual({ start: '09:00', end: '11:30' });
    expect(parseTimeRange('12:00 PM – 12:30 AM')).toEqual({ start: '12:00', end: '00:30' });
    expect(parseTimeRange('TBA')).toEqual({ start: null, end: null });
  });
});

describe('hasLegacyV1Data', () => {
  it('is false on a device without 1.x data, true with it', () => {
    expect(hasLegacyV1Data()).toBe(false);
    localStorage.setItem(LEGACY_KEYS.registrations, '[]');
    localStorage.setItem(LEGACY_KEYS.overrides, '{}');
    expect(hasLegacyV1Data()).toBe(false);
    localStorage.setItem(LEGACY_KEYS.overrides, JSON.stringify({ 'GD-01': { weeks: 3 } }));
    expect(hasLegacyV1Data()).toBe(true);
    localStorage.clear();
    localStorage.setItem(LEGACY_KEYS.attendance, '{not json');
    expect(hasLegacyV1Data()).toBe(true);
    seedLocalStorage(fixture());
    expect(hasLegacyV1Data()).toBe(true);
  });
});

describe('importLegacyV1', () => {
  it('brings over people, registrations, enrollments, payments, attendance and batches', async () => {
    seedLocalStorage(fixture());
    const before = snapshotLocalStorage();
    const store = new MemoryStore();
    const report = await importLegacyV1(store, { today: '2026-12-20', user: { userId: 'u', email: 'reg@example.org', displayName: 'Registrar', roles: ['registrar'], presenterId: null } });

    expect(report).toMatchObject({
      people: 6, registrations: 7, enrollments: 8, payments: 7, attendance: 5, batches: 1,
      offerings: 8, sessions: 3, messages: 1, alreadyImported: 0,
    });
    // The 1.x keys are untouched.
    expect(snapshotLocalStorage()).toEqual(before);

    // Two different people called Pat Example are kept apart; the repeat of the first is not a new person.
    const pats = await peopleNamed(store, 'Pat', 'Example');
    expect(pats).toHaveLength(2);
    expect(samePerson(pats[0], pats[1])).toBe(false);
    const patOne = pats.find(p => p.email === 'pat.one@example.org')!;
    const patTwo = pats.find(p => p.email === 'pat.two@example.org')!;
    expect(patTwo.street).toBe('12 Birch Lane');
    const regs = await store.collection('registrations').list();
    expect(regs.filter(r => r.personId === patOne.id)).toHaveLength(3); // reg-1, reg-3, reg-8
    expect(regs.filter(r => r.personId === patTwo.id)).toHaveLength(1);
    expect(report.warnings.join('\n')).toMatch(/share a name.*kept apart/);

    // Offerings are the 1.x catalog with its local edits.
    const offerings = await store.collection('offerings').list();
    const gd = offerings.find(o => o.number === 'GD-01')!;
    expect(gd.description).toBe('Changed in 1.x.');
    expect(gd.doorPriceCents).toBe(2000);
    expect(gd.schedule).toMatchObject({ kind: 'weekly', firstDate: '2025-09-02', count: 9, start: '18:00', end: '20:00' });
    expect(gd.feeCents).toBe(7500);

    // Pat One is not enrolled twice in GD-01.
    const enrollments = await store.collection('enrollments').list();
    expect(enrollments.filter(e => e.personId === patOne.id && e.offeringId === gd.id)).toHaveLength(1);
    expect(report.warnings.join('\n')).toMatch(/not added twice/);
    const reg1 = regs.find(r => r.totalCents === 16000)!;
    expect(reg1.source).toBe('online');
    expect(reg1.confirmation.emailedAt).not.toBeNull();

    // Payments: card, checks with numbers in a batch, cash, door money and donations.
    const payments = await store.collection('payments').list();
    const checks = payments.filter(p => p.method === 'check');
    expect(checks.map(p => p.checkNumber).sort()).toEqual(['1001', '1002']);
    const batch = (await store.collection('batches').list())[0];
    expect(batch.label).toBe('August deposit');
    expect(batch.preparedByName).toBe('Jo Treasurer');
    expect(checks.every(p => p.batchId === batch.id)).toBe(true);
    expect(report.warnings.join('\n')).toMatch(/1 check listed in a batch could not be matched/);
    const door = payments.find(p => p.kind === 'door')!;
    expect([door.amountCents, door.offeringId, door.receivedOn]).toEqual([3000, gd.id, '2025-09-02']);
    expect(payments.find(p => p.kind === 'donation')?.amountCents).toBe(500);
    expect(payments.some(p => p.amountCents === 0)).toBe(false);

    // Attendance: the latest 1.x record per meeting; marks resolved through 1.x roster keys.
    const sessions = await store.collection('sessions').list();
    expect(sessions.find(s => s.date === '2025-09-02')).toMatchObject({ walkInCount: 2, notes: 'Projector worked.' });
    expect(sessions.find(s => s.date === '2025-09-01')?.notes).toMatch(/3 of 9 registered people present/);
    const att = await store.collection('attendance').list();
    const robin = (await peopleNamed(store, 'Robin', 'Sample'))[0];
    const margaret = (await peopleNamed(store, 'Margaret', 'Yates'))[0];
    const at = (pid: string, date: string) => att.find(a => a.personId === pid && a.date === date)?.present;
    expect(at(patOne.id, '2025-09-02')).toBe(true);
    expect(at(patTwo.id, '2025-09-02')).toBe(true);
    expect(at(robin.id, '2025-09-02')).toBe(false);
    expect(at(margaret.id, '2025-09-03')).toBe(true); // marked under the sample-directory row "s-1"
    expect(at(patOne.id, '2025-09-03')).toBe(true);
    expect(report.warnings.join('\n')).toMatch(/1 attendance mark belonged to people in the built-in sample directory/);
    expect(report.warnings.join('\n')).toMatch(/1 attendance record named an unknown offering/);
    expect(report.warnings.join('\n')).toMatch(/only head counts/);

    // Skipped and explained.
    expect(report.warnings.join('\n')).toMatch(/1 registration had no name on it and was skipped/);
    expect(report.warnings.join('\n')).toMatch(/1 class choice named an offering that no longer exists/);
    expect(report.warnings.join('\n')).toMatch(/1 person had no email or phone number/);
    expect(report.warnings.join('\n')).toMatch(/1 walk-in contact matched someone already in People/);

    // Walk-in contact and the reminder log.
    const dana = (await peopleNamed(store, 'Dana', 'Walkin'))[0];
    expect(dana.memberStatus).toBe('prospect');
    const messages = await store.collection('messages').list();
    expect(messages[0]).toMatchObject({ channel: 'email', purpose: 'weekly', recipientCount: 12, status: 'handed-off', offeringIds: [gd.id] });

    // Settings, term and audit.
    const settings = await store.collection('settings').get(SETTINGS_ID);
    const terms = await store.collection('terms').list();
    expect(terms.map(x => x.name)).toEqual(['Fall 2025']);
    expect(settings?.currentTermId).toBe(terms[0].id);
    expect(settings?.categories).toEqual(expect.arrayContaining(['Current Events', 'Writing']));
    const audit = await store.collection('audit').list();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'import', userName: 'Registrar' });
  });

  it('running it again adds nothing and says so', async () => {
    seedLocalStorage(fixture());
    const store = new MemoryStore();
    await importLegacyV1(store, { today: '2026-12-20' });
    const counts = async () => Promise.all((['people', 'registrations', 'enrollments', 'payments', 'attendance', 'batches', 'sessions', 'offerings'] as const).map(c => store.collection(c).count()));
    const first = await counts();
    const again = await importLegacyV1(store, { today: '2026-12-20' });
    expect(await counts()).toEqual(first);
    expect(again).toMatchObject({ people: 0, registrations: 0, enrollments: 0, payments: 0, attendance: 0, batches: 0, offerings: 0 });
    expect(again.alreadyImported).toBeGreaterThan(30);
    expect(again.warnings.join('\n')).toMatch(/already been imported/);
    expect(await store.collection('audit').count()).toBe(1);
  });

  it('matches people already in the school by name and email or phone, never by name alone', async () => {
    seedLocalStorage({ [LEGACY_KEYS.registrations]: fixture()[LEGACY_KEYS.registrations].slice(0, 2) });
    const store = new MemoryStore();
    const existing = await store.collection('people').insert({
      firstName: 'Pat', lastName: 'Example', email: 'pat.two@example.org', birthDate: null, memberStatus: 'member',
      memberSince: null, contactPrefs: { email: true, sms: false, mail: false }, mergedIntoId: null, custom: {},
    });
    const report = await importLegacyV1(store, { today: '2026-12-20' });
    expect(report.people).toBe(1); // only the first Pat is new; the second is the existing member
    const regs = await store.collection('registrations').list();
    expect(regs.filter(r => r.personId === existing.id)).toHaveLength(1);
    expect((await store.collection('people').get(existing.id))?.memberStatus).toBe('member');
  });

  it('skips lists it cannot read and says which', async () => {
    localStorage.setItem(LEGACY_KEYS.registrations, '{broken');
    localStorage.setItem(LEGACY_KEYS.attendance, JSON.stringify({ not: 'a list' }));
    const report = await importLegacyV1(new MemoryStore(), { today: '2026-12-20' });
    expect(report.people).toBe(0);
    expect(report.warnings[0]).toMatch(/could not be read.*registrations, attendance records/);
  });

  it('works the same in the browser store (one transaction)', async () => {
    seedLocalStorage(fixture());
    const idb = new IndexedDbStore({ name: `legacy-${Date.now()}` });
    await idb.open();
    const report = await importLegacyV1(idb, { today: '2026-12-20' });
    expect(report.people).toBe(6);
    expect(await idb.collection('enrollments').count()).toBe(8);
    expect((await importLegacyV1(idb, { today: '2026-12-20' })).alreadyImported).toBeGreaterThan(30);
    expect(await idb.collection('people').count()).toBe(6);
    await idb.close();
  });
});
