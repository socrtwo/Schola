import { describe, expect, it } from 'vitest';
import { ledgerTotals, reconcile, studentBalances } from '../../src/reports/finance';
import { presentCount, rosterCount } from '../../src/store/attendance';
import { getDb, getStatus, resetStoreForTests, storageKey } from '../../src/store/db';
import { buildDemoDb, demoStudentId } from '../../src/store/demo';
import { integrityWarnings, validateDbShape } from '../../src/store/integrity';
import { hasLegacyData, LEGACY_KEYS, migrateLegacy } from '../../src/store/migrate';
import { possibleDuplicates } from '../../src/store/students';

/** Data exactly as Schola 1.3 stored it: dollars as floats, people identified by name. */
function seedLegacy() {
  const regs = [
    { id: 'reg-a1', mode: 'paper', studentName: 'Walk In Wendy', email: 'wendy@example.org', phone: '555-555-0142',
      street: '1 Elm St', city: 'Fairview', state: 'OH', zip: '43001',
      courseIds: ['GD-01', 'WM-02'], expectedAmount: 175, amountEnclosed: 100, paymentMethod: 'check', checkNumber: '2001',
      batchId: 'batch-x', recordedAt: 1_750_000_000_000, confirmationSent: true },
    { id: 'reg-a2', mode: 'online', studentName: 'walk in wendy', email: 'WENDY@example.org', phone: '',
      courseIds: ['TK-06'], expectedAmount: 90, amountEnclosed: 0, paymentMethod: 'none', recordedAt: 1_750_000_100_000, confirmationSent: false },
    { id: 'reg-a3', mode: 'paper', studentName: 'No Contact Nell', email: '', phone: '',
      courseIds: ['GD-01'], expectedAmount: 85, amountEnclosed: 85.1 + 0.2 - 0.3, paymentMethod: 'cash', recordedAt: 1_750_000_200_000, confirmationSent: false },
    { id: 'reg-a4', mode: 'paper', studentName: 'No Contact Nell', email: '', phone: '',
      courseIds: ['GONE-99'], expectedAmount: 10, amountEnclosed: 0, recordedAt: 1_750_000_300_000, confirmationSent: false },
    { id: 'reg-a5', studentName: '   ', courseIds: ['GD-01'] },
    'not a record', null,
  ];
  localStorage.setItem(LEGACY_KEYS.registrations, JSON.stringify(regs));
  localStorage.setItem(LEGACY_KEYS.attendance, JSON.stringify([
    { id: 'att-1', courseId: 'GD-01', sessionDate: '2025-09-02', registeredPresent: 9, registeredEnrolled: 12,
      doorCount: 3, doorRevenue: 36, donations: 12.5, notes: 'rainy', recordedAt: 1_750_100_000_000 },
    { id: 'att-2', courseId: 'GD-01', sessionDate: '2025-09-09', registeredPresent: 2, registeredEnrolled: 12,
      doorCount: 0, doorRevenue: 0, donations: 0, presentKeys: ['s-1', 'r-no contact nell'], recordedAt: 1_750_200_000_000 },
    { id: 'att-3', courseId: 'NOPE', sessionDate: '2025-09-09', registeredPresent: 1, registeredEnrolled: 1, doorCount: 0, doorRevenue: 0, donations: 0 },
  ]));
  localStorage.setItem(LEGACY_KEYS.batches, JSON.stringify([
    { id: 'batch-x', label: 'Batch Jun 15', preparedBy: 'Reg Istrar', preparedAt: 1_750_050_000_000, registrationIds: ['reg-a1', 'reg-missing'] },
  ]));
  localStorage.setItem(LEGACY_KEYS.contacts, JSON.stringify([{ id: 'ct-1', name: 'Door Dan', email: 'dan@example.org', phone: '' }]));
  localStorage.setItem(LEGACY_KEYS.reminderLog, JSON.stringify([{ id: 'r1', weekStart: '2025-09-01', courseIds: ['GD-01'], recipientCount: 14, sentAt: 1_750_300_000_000, channel: 'both' }]));
  localStorage.setItem(LEGACY_KEYS.overrides, JSON.stringify({ 'GD-01': { doorPrice: 12.5, weeks: 8, description: 'Edited description' }, 'ZZ-00': { weeks: 3 } }));
  localStorage.setItem(LEGACY_KEYS.cadence, '14');
  localStorage.setItem(LEGACY_KEYS.preparer, JSON.stringify('Reg Istrar'));
}

describe('upgrade from Schola 1.0–1.3 stored data', () => {
  it('is detected and converted automatically on first start', () => {
    seedLegacy();
    expect(hasLegacyData()).toBe(true);
    expect(getStatus()).toBe('ready');
    const db = getDb();
    expect(db.meta.dataset).toBe('demo');
    expect(db.meta.migratedFromLegacyAt).toBeGreaterThan(0);
    expect(validateDbShape(db)).toEqual([]);
    expect(integrityWarnings(db)).toEqual([]);
  });

  it('leaves the old keys exactly as they were', () => {
    seedLegacy();
    const before = Object.fromEntries(Object.values(LEGACY_KEYS).map(k => [k, localStorage.getItem(k)]));
    getDb();
    for (const [k, v] of Object.entries(before)) expect(localStorage.getItem(k), k).toBe(v);
  });

  it('converts registrations to people, enrollments and ledger entries', () => {
    seedLegacy();
    const db = getDb();
    const demo = buildDemoDb('test');
    expect(db.registrations.map(r => r.id)).toEqual(['reg-a1', 'reg-a2', 'reg-a3', 'reg-a4']);
    expect(db.meta.migrationSummary).toMatchObject({ registrations: 4, registrationsSkipped: 1, peopleAdded: 3, payments: 2, unknownOfferingsSkipped: 1 });

    // Wendy registered twice with the same email: one person, three enrollments.
    const wendys = db.students.filter(s => s.lastName === 'Wendy' || s.lastName === 'wendy');
    expect(wendys).toHaveLength(1);
    expect(db.registrations[0].studentId).toBe(wendys[0].id);
    expect(db.registrations[1].studentId).toBe(wendys[0].id);
    expect(db.registrations[1].studentMatch).toBe('email');
    expect(db.enrollments.filter(e => e.studentId === wendys[0].id).map(e => e.courseId).sort()).toEqual(['GD-01', 'TK-06', 'WM-02']);
    expect(wendys[0]).toMatchObject({ street: '1 Elm St', zip: '43001', source: 'migration' });

    // Two paper forms with only a name: kept as two people, flagged for review.
    const nells = db.students.filter(s => s.lastName === 'Nell');
    expect(nells).toHaveLength(2);
    expect(possibleDuplicates(db).some(g => g.length === 2 && g[0].lastName === 'Nell')).toBe(true);

    expect(db.students.length).toBe(demo.students.length + 3);
  });

  it('converts dollar floats to exact cents and reconciles', () => {
    seedLegacy();
    const db = getDb();
    const wendyPay = db.payments.find(p => p.id === 'pay-reg-a1')!;
    expect(wendyPay).toMatchObject({ amountCents: 10000, method: 'Check', checkNumber: '2001', category: 'Course Fee', registrationId: 'reg-a1' });
    const fee = (id: string) => db.courses.find(c => c.id === id)!.feeCents;
    expect(fee('GD-01')).toBe(7500);
    expect(wendyPay.allocations).toEqual([{ courseId: 'GD-01', amountCents: 7500 }, { courseId: 'WM-02', amountCents: 2500 }]);
    expect(db.payments.find(p => p.id === 'pay-reg-a3')!.amountCents).toBe(8500); // 85.1 + 0.2 - 0.3 in binary floating point
    expect(db.registrations[0]).toMatchObject({ expectedCents: 17500, amountEnclosedCents: 10000 });

    const total = 228000 + 10000 + 8500 + 3600 + 1250;
    expect(ledgerTotals(db).totalCents).toBe(total);
    expect(reconcile(db)).toMatchObject({ ok: true, ledgerCents: total });
    const wendy = studentBalances(db).find(b => b.student.email === 'wendy@example.org')!;
    const fees = fee('GD-01') + fee('WM-02') + fee('TK-06');
    expect(wendy).toMatchObject({ feesCents: fees, paidCents: 10000, balanceCents: fees - 10000 });
  });

  it('converts attendance, keeping totals where individuals were never recorded', () => {
    seedLegacy();
    const db = getDb();
    expect(db.attendance).toHaveLength(2);
    const old = db.attendance.find(a => a.id === 'att-1')!;
    expect(old.individualsRecorded).toBe(false);
    expect(presentCount(old)).toBe(9);
    expect(rosterCount(old)).toBe(12);
    expect(old).toMatchObject({ doorCount: 3, doorRevenueCents: 3600, donationsCents: 1250, notes: 'rainy' });
    expect(db.payments.find(p => p.id === 'pay-att-att-1-door')).toMatchObject({ amountCents: 3600, category: 'Door', courseId: 'GD-01', sessionId: 'att-1' });
    expect(db.payments.find(p => p.id === 'pay-att-att-1-don')).toMatchObject({ amountCents: 1250, category: 'Donation' });

    // Keys written by development builds resolve to people when unambiguous.
    const keyed = db.attendance.find(a => a.id === 'att-2')!;
    const nell = db.students.find(s => s.lastName === 'Nell' && db.enrollments.some(e => e.studentId === s.id && e.courseId === 'GD-01'))!;
    expect(keyed.individualsRecorded).toBe(true);
    expect(keyed.presentStudentIds.sort()).toEqual([demoStudentId(1), nell.id].sort());
    expect(db.meta.migrationSummary).toMatchObject({ attendanceSessions: 2, attendanceSkipped: 1 });
  });

  it('converts check batches from registrations to ledger entries', () => {
    seedLegacy();
    const db = getDb();
    expect(db.batches).toHaveLength(1);
    expect(db.batches[0]).toMatchObject({ id: 'batch-x', label: 'Batch Jun 15', preparedBy: 'Reg Istrar', paymentIds: ['pay-reg-a1'], status: 'open' });
    expect(db.payments.find(p => p.id === 'pay-reg-a1')!.batchId).toBe('batch-x');
    expect(db.meta.migrationSummary!.batchLinesSkipped).toBe(1);
  });

  it('carries over contacts, the reminder log, offering edits and settings', () => {
    seedLegacy();
    const db = getDb();
    expect(db.contacts).toEqual([{ id: 'ct-1', name: 'Door Dan', email: 'dan@example.org', phone: '' }]);
    expect(db.reminderLog).toHaveLength(1);
    expect(db.reminderLog[0]).toMatchObject({ recipientCount: 14, channel: 'both' });
    const gd = db.courses.find(c => c.id === 'GD-01')!;
    expect(gd).toMatchObject({ doorPriceCents: 1250, weeks: 8, description: 'Edited description' });
    expect(db.settings).toMatchObject({ reminderCadenceDays: 14, preparerName: 'Reg Istrar' });
  });

  it('is stored, so it runs once and the result survives a restart', () => {
    seedLegacy();
    const first = JSON.stringify(getDb());
    expect(localStorage.getItem(storageKey('meta'))).not.toBeNull();
    resetStoreForTests();
    expect(JSON.stringify(getDb())).toBe(first);
  });

  it('gives the same ids when run again on the same data', () => {
    seedLegacy();
    const a = migrateLegacy(buildDemoDb('test'), 'test', 5);
    const b = migrateLegacy(buildDemoDb('test'), 'test', 5);
    expect(a.payments.map(p => p.id)).toEqual(b.payments.map(p => p.id));
    expect(a.registrations.map(r => r.id)).toEqual(b.registrations.map(r => r.id));
    expect(a.enrollments.map(e => e.id)).toEqual(b.enrollments.map(e => e.id));
    expect(a.attendance.map(s => s.id)).toEqual(b.attendance.map(s => s.id));
  });

  it('tolerates unreadable legacy lists without losing the readable ones', () => {
    seedLegacy();
    localStorage.setItem(LEGACY_KEYS.attendance, '[{"id":"att-1","courseId":"GD-');
    localStorage.setItem(LEGACY_KEYS.contacts, '{"not":"a list"}');
    expect(getStatus()).toBe('ready');
    const db = getDb();
    expect(db.registrations).toHaveLength(4);
    expect(db.attendance).toHaveLength(0);
    expect(db.contacts).toHaveLength(0);
    expect(db.meta.migrationSummary!.unreadableLists).toBe(1);
    expect(localStorage.getItem(LEGACY_KEYS.attendance)).toBe('[{"id":"att-1","courseId":"GD-');
  });

  it('does not treat leftover preferences alone as data to convert', () => {
    localStorage.setItem(LEGACY_KEYS.cadence, '7');
    localStorage.setItem(LEGACY_KEYS.preparer, '""');
    localStorage.setItem(LEGACY_KEYS.registrations, '[]');
    expect(hasLegacyData()).toBe(false);
    expect(getStatus()).toBe('uninitialized');
  });
});
