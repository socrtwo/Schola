import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/domain/errors';
import { ledgerTotals, reconcile } from '../../src/reports/finance';
import { attendanceByCourse, attendanceByStudent } from '../../src/reports/attendance';
import {
  deleteSession, donationPaymentId, doorPaymentId, findSession, presentCount, saveSession, sessionsFor,
} from '../../src/store/attendance';
import {
  batchablePayments, batchSummary, createBatch, deleteBatch, reconcileBatch, removeFromBatch, reopenBatch,
} from '../../src/store/batches';
import { addCourse, deleteCourse, setCourseArchived, updateCourse } from '../../src/store/courses';
import { getDb, initialize, mutate, resetStoreForTests } from '../../src/store/db';
import { cancelEnrollment, enroll } from '../../src/store/enrollments';
import {
  addPayment, findDuplicatePayments, paymentsNeedingReview, unvoidPayment, updatePayment, voidPayment,
} from '../../src/store/payments';
import { submitRegistration } from '../../src/store/registrations';
import { blankDb, course, student } from '../helpers/fixtures';

const code = (fn: () => unknown): string => {
  try { fn(); } catch (e) { if (e instanceof DomainError) return e.code; throw e; }
  return 'no-error';
};

describe('payments', () => {
  it('rejects invalid entries', () => {
    const db = blankDb();
    const base = { date: '2025-09-01', amountCents: 100, category: 'Donation', method: 'Cash' } as const;
    expect(code(() => addPayment(db, { ...base, date: '09/01/2025' }))).toBe('bad-date');
    expect(code(() => addPayment(db, { ...base, amountCents: 0 }))).toBe('bad-amount');
    expect(code(() => addPayment(db, { ...base, amountCents: 10.5 }))).toBe('bad-amount');
    expect(code(() => addPayment(db, { ...base, studentId: 'ghost' }))).toBe('student-not-found');
    expect(code(() => addPayment(db, { ...base, courseId: 'ghost' }))).toBe('course-not-found');
    expect(db.payments).toHaveLength(0);
  });

  it('rejects a split that exceeds the payment', () => {
    const db = blankDb();
    const a = course(db);
    const b = course(db);
    expect(code(() => addPayment(db, {
      date: '2025-09-01', amountCents: 10000, category: 'Course Fee', method: 'Cash',
      allocations: [{ courseId: a.id, amountCents: 8500 }, { courseId: b.id, amountCents: 8500 }],
    }))).toBe('bad-allocation');
  });

  it('detects the same check entered twice', () => {
    const db = blankDb();
    const s = student(db, 'Chk', 'Payer');
    const input = { date: '2025-09-01', amountCents: 8500, category: 'Course Fee', method: 'Check', checkNumber: '1234', studentId: s.id } as const;
    addPayment(db, input);
    expect(code(() => addPayment(db, { ...input, date: '2025-09-05' }))).toBe('duplicate-payment');
    expect(db.payments).toHaveLength(1);
    // Different payer with the same check number is a different check.
    const other = student(db, 'Other', 'Payer');
    addPayment(db, { ...input, studentId: other.id });
    // Staff can confirm a genuine second payment.
    addPayment(db, input, { allowDuplicate: true });
    expect(db.payments).toHaveLength(3);
  });

  it('flags a look-alike cash entry as possible, without blocking it', () => {
    const db = blankDb();
    const s = student(db, 'Cash', 'Payer');
    const input = { date: '2025-09-01', amountCents: 2000, category: 'Donation', method: 'Cash', studentId: s.id } as const;
    addPayment(db, input);
    const dup = findDuplicatePayments(db, input);
    expect(dup.exact).toHaveLength(0);
    expect(dup.possible).toHaveLength(1);
  });

  it('never imports the same external transaction twice, even when asked to allow duplicates', () => {
    const db = blankDb();
    const input = { date: '2025-09-01', amountCents: 6000, category: 'Other', method: 'Credit Card', externalId: 'square:abc' } as const;
    addPayment(db, input);
    expect(code(() => addPayment(db, input, { allowDuplicate: true }))).toBe('duplicate-payment');
  });

  it('voids instead of deleting, and a voided payment counts as nothing', () => {
    const db = blankDb();
    const p = addPayment(db, { date: '2025-09-01', amountCents: 5000, category: 'Donation', method: 'Cash', payerName: 'Anon' });
    expect(code(() => voidPayment(db, p.id, '  '))).toBe('reason-required');
    voidPayment(db, p.id, 'entered twice');
    expect(db.payments).toHaveLength(1);
    expect(db.payments[0]).toMatchObject({ voided: true, voidReason: 'entered twice', amountCents: 5000 });
    expect(ledgerTotals(db).totalCents).toBe(0);
    expect(reconcile(db).ok).toBe(true);
    unvoidPayment(db, p.id);
    expect(ledgerTotals(db).totalCents).toBe(5000);
  });

  it('edits keep identity and links', () => {
    const db = blankDb();
    const c = course(db);
    const r = submitRegistration(db, { mode: 'paper', person: { firstName: 'Ed', lastName: 'It' }, courseIds: [c.id], paymentMethod: 'check', checkNumber: '1', amountEnclosedCents: 8500 });
    const p = r.payments[0];
    const updated = updatePayment(db, p.id, { date: p.date, amountCents: 8000, category: 'Course Fee', method: 'Check', checkNumber: '1', studentId: r.student.id });
    expect(updated.id).toBe(p.id);
    expect(updated.registrationId).toBe(r.registration.id);
    expect(updated.amountCents).toBe(8000);
    expect(updated.allocations).toEqual([{ courseId: c.id, amountCents: 8000 }]);
  });

  it('lists course-fee money that is not tied to a person', () => {
    const db = blankDb();
    addPayment(db, { date: '2025-09-01', amountCents: 8500, category: 'Course Fee', method: 'Cash', payerName: 'Unknown Payer' });
    addPayment(db, { date: '2025-09-01', amountCents: 500, category: 'Donation', method: 'Cash' });
    expect(paymentsNeedingReview(db)).toHaveLength(1);
  });
});

describe('attendance', () => {
  function setup() {
    const db = blankDb();
    const c = course(db);
    const people = ['Ann', 'Bob', 'Cy'].map(n => student(db, n, 'Roster'));
    people.forEach(p => enroll(db, p.id, c.id));
    return { db, c, people };
  }

  it('records who attended, not just how many', () => {
    const { db, c, people } = setup();
    const s = saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [people[0].id, people[2].id], doorCount: 0, doorRevenueCents: 0, donationsCents: 0 });
    expect(s.individualsRecorded).toBe(true);
    expect(s.presentStudentIds).toEqual([people[0].id, people[2].id]);
    expect(s.rosterStudentIds.sort()).toEqual(people.map(p => p.id).sort());
    expect(presentCount(s)).toBe(2);
  });

  it('can be reopened and corrected without creating a second record', () => {
    const { db, c, people } = setup();
    const first = saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [people[0].id], doorCount: 2, doorRevenueCents: 2000, donationsCents: 500, notes: 'first pass' });
    const again = saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [people[0].id, people[1].id], doorCount: 3, doorRevenueCents: 3000, donationsCents: 0 });
    expect(again.id).toBe(first.id);
    expect(again.recordedAt).toBe(first.recordedAt);
    expect(db.attendance).toHaveLength(1);
    expect(findSession(db, c.id, '2025-09-02')!.presentStudentIds).toHaveLength(2);
    expect(findSession(db, c.id, '2025-09-02')!.notes).toBeUndefined();
  });

  it('puts door money on the ledger exactly once, however often the session is saved', () => {
    const { db, c } = setup();
    const input = { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [], doorCount: 2, doorRevenueCents: 2000, donationsCents: 500 };
    const s = saveSession(db, input);
    saveSession(db, input);
    saveSession(db, { ...input, doorRevenueCents: 2500 });
    expect(db.payments.map(p => [p.id, p.category, p.amountCents]).sort()).toEqual([
      [donationPaymentId(s.id), 'Donation', 500],
      [doorPaymentId(s.id), 'Door', 2500],
    ].sort());
    expect(ledgerTotals(db).totalCents).toBe(3000);
    saveSession(db, { ...input, doorRevenueCents: 0, donationsCents: 0 });
    expect(db.payments).toHaveLength(0);
  });

  it('survives closing and reopening the application', () => {
    initialize('own');
    const ids = mutate(db => {
      const c = course(db);
      const p = student(db, 'Per', 'Sisted');
      enroll(db, p.id, c.id);
      saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [p.id], doorCount: 1, doorRevenueCents: 1000, donationsCents: 0 });
      return { c: c.id, p: p.id };
    });
    resetStoreForTests();
    const s = findSession(getDb(), ids.c, '2025-09-02')!;
    expect(s.presentStudentIds).toEqual([ids.p]);
    expect(s.doorRevenueCents).toBe(1000);
    expect(ledgerTotals(getDb()).totalCents).toBe(1000);
  });

  it('keeps earlier absences visible after someone leaves the class', () => {
    const { db, c, people } = setup();
    saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [people[0].id], doorCount: 0, doorRevenueCents: 0, donationsCents: 0 });
    cancelEnrollment(db, db.enrollments.find(e => e.studentId === people[1].id)!.id);
    // Correcting the old session must not drop Bob from its roster.
    const s = saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [people[0].id], doorCount: 0, doorRevenueCents: 0, donationsCents: 0 });
    expect(s.rosterStudentIds).toContain(people[1].id);
    const rows = attendanceByStudent(db, c.id);
    expect(rows.find(r => r.student.id === people[1].id)).toMatchObject({ sessions: 1, attended: 0 });
    expect(rows.find(r => r.student.id === people[0].id)).toMatchObject({ sessions: 1, attended: 1 });
  });

  it('deleting a session removes its ledger entries', () => {
    const { db, c } = setup();
    const s = saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [], doorCount: 1, doorRevenueCents: 1000, donationsCents: 200 });
    deleteSession(db, s.id);
    expect(db.attendance).toHaveLength(0);
    expect(db.payments).toHaveLength(0);
  });

  it('door money cannot be edited or voided from the ledger', () => {
    const { db, c } = setup();
    const s = saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [], doorCount: 1, doorRevenueCents: 1000, donationsCents: 0 });
    expect(code(() => voidPayment(db, doorPaymentId(s.id), 'x'))).toBe('managed-payment');
  });

  it('summarises attendance by offering', () => {
    const { db, c, people } = setup();
    saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [people[0].id, people[1].id], doorCount: 2, doorRevenueCents: 2000, donationsCents: 0 });
    saveSession(db, { courseId: c.id, sessionDate: '2025-09-09', presentStudentIds: [people[0].id], doorCount: 0, doorRevenueCents: 0, donationsCents: 300 });
    const row = attendanceByCourse(db).find(r => r.course.id === c.id)!;
    expect(row).toMatchObject({ sessions: 2, presentTotal: 3, rosterTotal: 6, doorCount: 2, doorRevenueCents: 2000, donationsCents: 300, lastSessionDate: '2025-09-09' });
    expect(row.rate).toBeCloseTo(0.5);
    expect(sessionsFor(db, c.id).map(s => s.sessionDate)).toEqual(['2025-09-09', '2025-09-02']);
  });

  it('validates input', () => {
    const { db, c } = setup();
    const base = { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [], doorCount: 0, doorRevenueCents: 0, donationsCents: 0 };
    expect(code(() => saveSession(db, { ...base, sessionDate: 'tomorrow' }))).toBe('bad-date');
    expect(code(() => saveSession(db, { ...base, doorCount: -1 }))).toBe('bad-count');
    expect(code(() => saveSession(db, { ...base, doorRevenueCents: 10.5 }))).toBe('bad-amount');
    expect(code(() => saveSession(db, { ...base, courseId: 'ghost' }))).toBe('course-not-found');
  });
});

describe('check batches and treasurer reconciliation', () => {
  function setup() {
    const db = blankDb();
    const c = course(db);
    const pays = ['A', 'B', 'C'].map((n, i) => submitRegistration(db, {
      mode: 'paper', person: { firstName: n, lastName: 'Payer' }, courseIds: [c.id],
      paymentMethod: i === 2 ? 'cash' : 'check', checkNumber: i === 2 ? undefined : `10${i}`, amountEnclosedCents: 8500,
    }).payments[0]);
    addPayment(db, { date: '2025-09-01', amountCents: 6000, category: 'Course Fee', method: 'Credit Card', payerName: 'Card Payer' });
    return { db, c, pays };
  }

  it('offers only unbatched checks and cash', () => {
    const { db, pays } = setup();
    expect(batchablePayments(db).map(p => p.id).sort()).toEqual(pays.map(p => p.id).sort());
  });

  it('a payment can be in only one batch', () => {
    const { db, pays } = setup();
    const batch = createBatch(db, { preparedBy: 'Registrar', paymentIds: [pays[0].id, pays[1].id] });
    expect(batchablePayments(db).map(p => p.id)).toEqual([pays[2].id]);
    expect(code(() => createBatch(db, { preparedBy: 'Registrar', paymentIds: [pays[1].id, pays[2].id] }))).toBe('already-batched');
    expect(batchSummary(db, batch)).toMatchObject({ totalCents: 17000, checkCents: 17000, cashCents: 0, checkCount: 2 });
    expect(db.settings.preparerName).toBe('Registrar');
  });

  it('requires a preparer and at least one payment', () => {
    const { db, pays } = setup();
    expect(code(() => createBatch(db, { preparedBy: ' ', paymentIds: [pays[0].id] }))).toBe('preparer-required');
    expect(code(() => createBatch(db, { preparedBy: 'R', paymentIds: [] }))).toBe('empty-batch');
  });

  it('reconciles against the bank deposit and insists on an explanation for a difference', () => {
    const { db, pays } = setup();
    const batch = createBatch(db, { preparedBy: 'Registrar', paymentIds: pays.map(p => p.id) });
    expect(code(() => reconcileBatch(db, batch.id, { depositDate: '2025-09-05', depositAmountCents: 25000, reconciledBy: 'Treasurer' }))).toBe('variance-needs-note');
    reconcileBatch(db, batch.id, { depositDate: '2025-09-05', depositAmountCents: 25000, reconciledBy: 'Treasurer', notes: 'One $5 bill short; recounted.' });
    const s = batchSummary(db, db.batches[0]);
    expect(s.totalCents).toBe(25500);
    expect(s.varianceCents).toBe(-500);
    expect(db.batches[0].status).toBe('reconciled');
  });

  it('locks reconciled batches and their payments until reopened', () => {
    const { db, pays } = setup();
    const batch = createBatch(db, { preparedBy: 'R', paymentIds: [pays[0].id] });
    reconcileBatch(db, batch.id, { depositDate: '2025-09-05', depositAmountCents: 8500, reconciledBy: 'T' });
    expect(code(() => deleteBatch(db, batch.id))).toBe('batch-reconciled');
    expect(code(() => voidPayment(db, pays[0].id, 'oops'))).toBe('batch-reconciled');
    expect(code(() => removeFromBatch(db, batch.id, pays[0].id))).toBe('batch-reconciled');
    reopenBatch(db, batch.id);
    voidPayment(db, pays[0].id, 'bounced');
    expect(db.batches[0].paymentIds).toEqual([]);
  });

  it('deleting an open batch releases its payments', () => {
    const { db, pays } = setup();
    const batch = createBatch(db, { preparedBy: 'R', paymentIds: [pays[0].id, pays[2].id] });
    deleteBatch(db, batch.id);
    expect(db.batches).toHaveLength(0);
    expect(batchablePayments(db)).toHaveLength(3);
  });

  it('includes door cash so the whole deposit can be reconciled', () => {
    const { db, c } = setup();
    saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [], doorCount: 2, doorRevenueCents: 2000, donationsCents: 0 });
    expect(batchablePayments(db).some(p => p.category === 'Door')).toBe(true);
  });
});

describe('offerings', () => {
  it('validates and protects offerings that have history', () => {
    const db = blankDb();
    const c = course(db, { code: 'GD-01' });
    expect(code(() => addCourse(db, { title: '', capacity: 5, feeCents: 0 }))).toBe('title-required');
    expect(code(() => addCourse(db, { title: 'X', capacity: 0, feeCents: 0 }))).toBe('bad-capacity');
    expect(code(() => addCourse(db, { title: 'X', capacity: 5, feeCents: -1 }))).toBe('bad-amount');
    expect(code(() => addCourse(db, { title: 'X', code: 'gd-01', capacity: 5, feeCents: 0 }))).toBe('code-in-use');
    expect(code(() => addCourse(db, { title: 'X', capacity: 5, feeCents: 0, imageUrl: 'javascript:alert(1)' }))).toBe('bad-image');
    const s = student(db, 'En', 'Rolled');
    enroll(db, s.id, c.id);
    expect(code(() => deleteCourse(db, c.id))).toBe('course-in-use');
    setCourseArchived(db, c.id, true);
    expect(code(() => enroll(db, student(db, 'La', 'Te').id, c.id))).toBe('course-archived');
  });

  it('a fee change does not alter what enrolled people were charged', () => {
    const db = blankDb();
    const c = course(db, { feeCents: 8500 });
    const s = student(db, 'Old', 'Price');
    enroll(db, s.id, c.id);
    updateCourse(db, c.id, { ...c, feeCents: 9900 });
    expect(db.enrollments[0].feeCents).toBe(8500);
    const t = student(db, 'New', 'Price');
    expect(enroll(db, t.id, c.id).feeCents).toBe(9900);
  });
});
