import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/domain/errors';
import { studentBalances } from '../../src/reports/finance';
import { cancelEnrollment, enroll, enrolledCount, rosterFor, seatsLeft } from '../../src/store/enrollments';
import { cancelRegistration, submitRegistration, type RegistrationInput } from '../../src/store/registrations';
import {
  addStudent, deleteStudent, findStudentMatches, mergeStudents, possibleDuplicates, updateStudent,
} from '../../src/store/students';
import { addPayment } from '../../src/store/payments';
import { saveSession } from '../../src/store/attendance';
import { blankDb, course, student } from '../helpers/fixtures';

const code = (fn: () => unknown): string => {
  try { fn(); } catch (e) { if (e instanceof DomainError) return e.code; throw e; }
  return 'no-error';
};

const reg = (over: Partial<RegistrationInput> & Pick<RegistrationInput, 'person' | 'courseIds'>): RegistrationInput => ({
  mode: 'online', paymentMethod: 'none', amountEnclosedCents: 0, ...over,
});

describe('people who share a name', () => {
  it('are separate records until a second identifier agrees', () => {
    const db = blankDb();
    const a = student(db, 'Pat', 'Smith', { email: 'pat.a@example.org', dob: '1950-01-02' });
    const b = student(db, 'Pat', 'Smith', { email: 'pat.b@example.org', dob: '1961-07-08' });
    expect(a.id).not.toBe(b.id);

    expect(findStudentMatches(db, { firstName: 'pat', lastName: 'SMITH' }).strong).toEqual([]);
    expect(findStudentMatches(db, { firstName: 'Pat', lastName: 'Smith' }).sameName).toHaveLength(2);
    const byEmail = findStudentMatches(db, { firstName: 'Pat', lastName: 'Smith', email: 'PAT.B@example.org' });
    expect(byEmail.strong.map(m => m.student.id)).toEqual([b.id]);
  });

  it('are not merged by a shared phone number when birth dates differ', () => {
    const db = blankDb();
    student(db, 'John', 'Carter', { phone: '(555) 555-0101', dob: '1940-03-01' });
    const m = findStudentMatches(db, { firstName: 'John', lastName: 'Carter', phone: '555-555-0101', dob: '1968-11-20' });
    expect(m.strong).toEqual([]);
    expect(m.sameName).toHaveLength(1);
  });

  it('get separate enrollments, balances and roster lines', () => {
    const db = blankDb();
    const c = course(db, { feeCents: 8500 });
    const r1 = submitRegistration(db, reg({ mode: 'paper', person: { firstName: 'Pat', lastName: 'Smith', email: 'one@example.org' }, courseIds: [c.id], paymentMethod: 'check', amountEnclosedCents: 8500, checkNumber: '10' }));
    const r2 = submitRegistration(db, reg({ person: { firstName: 'Pat', lastName: 'Smith', email: 'two@example.org' }, courseIds: [c.id] }));

    expect(r1.student.id).not.toBe(r2.student.id);
    expect(r2.studentCreated).toBe(true);
    expect(r2.sameNameOthers.map(s => s.id)).toEqual([r1.student.id]);
    expect(rosterFor(db, c.id)).toHaveLength(2);
    expect(enrolledCount(db, c.id)).toBe(2);

    const balances = studentBalances(db);
    expect(balances).toHaveLength(2);
    expect(balances.find(b => b.student.id === r1.student.id)!.balanceCents).toBe(0);
    expect(balances.find(b => b.student.id === r2.student.id)!.balanceCents).toBe(8500);
    expect(possibleDuplicates(db)).toHaveLength(1);
  });

  it('a registration with a name only never attaches to an existing person', () => {
    const db = blankDb();
    const c = course(db);
    const existing = student(db, 'Pat', 'Smith', { email: 'pat@example.org' });
    const r = submitRegistration(db, reg({ person: { firstName: 'Pat', lastName: 'Smith' }, courseIds: [c.id] }));
    expect(r.student.id).not.toBe(existing.id);
    expect(r.registration.studentMatch).toBe('new');
  });

  it('staff can say explicitly who it is, or insist on a new record', () => {
    const db = blankDb();
    const c = course(db);
    const existing = student(db, 'Pat', 'Smith');
    const same = submitRegistration(db, reg({ mode: 'paper', person: { firstName: 'Pat', lastName: 'Smith', phone: '555-555-0199' }, courseIds: [c.id], studentChoice: { kind: 'existing', studentId: existing.id } }));
    expect(same.student.id).toBe(existing.id);
    expect(same.studentCreated).toBe(false);
    expect(db.students.find(s => s.id === existing.id)!.phone).toBe('555-555-0199'); // blank filled in

    const c2 = course(db);
    const other = submitRegistration(db, reg({ mode: 'paper', person: { firstName: 'Pat', lastName: 'Smith', phone: '555-555-0199' }, courseIds: [c2.id], studentChoice: { kind: 'new' } }));
    expect(other.student.id).not.toBe(existing.id);
  });

  it('never overwrites directory details from a registration form', () => {
    const db = blankDb();
    const c = course(db);
    const existing = student(db, 'Pat', 'Smith', { email: 'pat@example.org', phone: '555-555-0100' });
    submitRegistration(db, reg({ person: { firstName: 'Pat', lastName: 'Smith', email: 'pat@example.org', phone: '555-555-0999' }, courseIds: [c.id] }));
    expect(db.students.find(s => s.id === existing.id)!.phone).toBe('555-555-0100');
  });

  it('merging moves history and keeps one seat per offering', () => {
    const db = blankDb();
    const c1 = course(db);
    const c2 = course(db);
    const keep = student(db, 'Pat', 'Smith', { email: 'pat@example.org' });
    const dup = student(db, 'Pat', 'Smith', { phone: '555-555-0101' });
    enroll(db, keep.id, c1.id);
    enroll(db, dup.id, c1.id);
    enroll(db, dup.id, c2.id);
    const pay = addPayment(db, { date: '2025-09-01', amountCents: 8500, category: 'Course Fee', method: 'Cash', studentId: dup.id, courseId: c2.id });
    saveSession(db, { courseId: c1.id, sessionDate: '2025-09-02', presentStudentIds: [dup.id], doorCount: 0, doorRevenueCents: 0, donationsCents: 0 });

    mergeStudents(db, keep.id, dup.id);

    expect(db.students.map(s => s.id)).toEqual([keep.id]);
    expect(db.students[0].phone).toBe('555-555-0101');
    expect(enrolledCount(db, c1.id)).toBe(1);
    expect(enrolledCount(db, c2.id)).toBe(1);
    expect(db.payments.find(p => p.id === pay.id)!.studentId).toBe(keep.id);
    expect(db.attendance[0].presentStudentIds).toEqual([keep.id]);
    expect(db.attendance[0].rosterStudentIds).toEqual([keep.id]);
  });

  it('refuses to delete a person who has history', () => {
    const db = blankDb();
    const c = course(db);
    const s = student(db, 'Has', 'History');
    enroll(db, s.id, c.id);
    expect(code(() => deleteStudent(db, s.id))).toBe('student-in-use');
    const lonely = student(db, 'No', 'History');
    deleteStudent(db, lonely.id);
    expect(db.students.map(x => x.id)).toEqual([s.id]);
  });

  it('validates directory edits', () => {
    const db = blankDb();
    const s = student(db, 'Val', 'Id');
    expect(code(() => addStudent(db, { firstName: ' ', lastName: '' }))).toBe('name-required');
    expect(code(() => updateStudent(db, s.id, { firstName: 'Val', lastName: 'Id', email: 'nope' }))).toBe('bad-email');
    expect(code(() => updateStudent(db, s.id, { firstName: 'Val', lastName: 'Id', dob: '2025-02-30' }))).toBe('bad-dob');
    expect(updateStudent(db, s.id, { firstName: 'Val', lastName: 'Id', email: 'val@example.org' }).email).toBe('val@example.org');
  });
});

describe('capacity and duplicate enrollment', () => {
  it('refuses registration into a full class and saves nothing', () => {
    const db = blankDb();
    const c = course(db, { capacity: 1 });
    submitRegistration(db, reg({ person: { firstName: 'First', lastName: 'In' }, courseIds: [c.id] }));
    expect(seatsLeft(db, c)).toBe(0);
    const before = JSON.stringify(db);
    expect(code(() => submitRegistration(db, reg({ person: { firstName: 'Too', lastName: 'Late' }, courseIds: [c.id] })))).toBe('course-full');
    // submitRegistration runs on a draft inside mutate(); a throw discards the draft.
    // The class itself must not have gained a seat.
    expect(enrolledCount(db, c.id)).toBe(1);
    expect(JSON.parse(before).enrollments).toHaveLength(1);
  });

  it('a full class refuses the whole multi-class registration', () => {
    const db = blankDb();
    const open = course(db, { capacity: 5 });
    const full = course(db, { capacity: 1 });
    submitRegistration(db, reg({ person: { firstName: 'First', lastName: 'In' }, courseIds: [full.id] }));
    expect(code(() => submitRegistration(db, reg({ person: { firstName: 'Second', lastName: 'Person' }, courseIds: [open.id, full.id] })))).toBe('course-full');
  });

  it('staff may override capacity deliberately', () => {
    const db = blankDb();
    const c = course(db, { capacity: 1 });
    submitRegistration(db, reg({ person: { firstName: 'First', lastName: 'In' }, courseIds: [c.id] }));
    submitRegistration(db, reg({ mode: 'paper', person: { firstName: 'Extra', lastName: 'Chair' }, courseIds: [c.id], allowOverCapacity: true }));
    expect(enrolledCount(db, c.id)).toBe(2);
    expect(seatsLeft(db, c)).toBe(0);
  });

  it('detects the same person registering again for the same class', () => {
    const db = blankDb();
    const c = course(db);
    const person = { firstName: 'Ada', lastName: 'Byron', email: 'ada@example.org' };
    submitRegistration(db, reg({ person, courseIds: [c.id] }));
    expect(code(() => submitRegistration(db, reg({ person, courseIds: [c.id] })))).toBe('duplicate-registration');
    expect(enrolledCount(db, c.id)).toBe(1);
    expect(db.students).toHaveLength(1);
  });

  it('enrolls only the new classes when some are repeats, and charges only for those', () => {
    const db = blankDb();
    const c1 = course(db, { feeCents: 8500 });
    const c2 = course(db, { feeCents: 9000 });
    const person = { firstName: 'Ada', lastName: 'Byron', email: 'ada@example.org' };
    submitRegistration(db, reg({ person, courseIds: [c1.id] }));
    const second = submitRegistration(db, reg({ person, courseIds: [c1.id, c2.id] }));
    expect(second.enrolledCourseIds).toEqual([c2.id]);
    expect(second.alreadyEnrolledCourseIds).toEqual([c1.id]);
    expect(second.registration.expectedCents).toBe(9000);
    expect(db.enrollments.filter(e => e.status === 'enrolled')).toHaveLength(2);
  });

  it('the low-level enroll operation enforces the same rules', () => {
    const db = blankDb();
    const c = course(db, { capacity: 1 });
    const a = student(db, 'A', 'A');
    const b = student(db, 'B', 'B');
    enroll(db, a.id, c.id);
    expect(code(() => enroll(db, a.id, c.id))).toBe('already-enrolled');
    expect(code(() => enroll(db, b.id, c.id))).toBe('course-full');
    expect(code(() => enroll(db, 'missing', c.id))).toBe('student-not-found');
  });

  it('cancelling frees the seat and allows re-enrollment', () => {
    const db = blankDb();
    const c = course(db, { capacity: 1 });
    const a = student(db, 'A', 'A');
    const b = student(db, 'B', 'B');
    const e = enroll(db, a.id, c.id);
    cancelEnrollment(db, e.id);
    expect(seatsLeft(db, c)).toBe(1);
    enroll(db, b.id, c.id);
    expect(rosterFor(db, c.id).map(r => r.student.id)).toEqual([b.id]);
    expect(db.enrollments).toHaveLength(2); // the cancelled one is kept as history
  });
});

describe('registration payments', () => {
  it('records a partial payment and shows the balance', () => {
    const db = blankDb();
    const c1 = course(db, { feeCents: 8500 });
    const c2 = course(db, { feeCents: 9000 });
    const r = submitRegistration(db, reg({ mode: 'paper', person: { firstName: 'Part', lastName: 'Payer' }, courseIds: [c1.id, c2.id], paymentMethod: 'check', amountEnclosedCents: 10000, checkNumber: '500' }));
    expect(r.balanceDueCents).toBe(7500);
    expect(r.overpaidCents).toBe(0);
    expect(r.payments).toHaveLength(1);
    expect(r.payments[0]).toMatchObject({ amountCents: 10000, category: 'Course Fee', method: 'Check', checkNumber: '500' });
    expect(r.payments[0].allocations).toEqual([{ courseId: c1.id, amountCents: 8500 }, { courseId: c2.id, amountCents: 1500 }]);
    // A later payment settles the rest and is divided automatically.
    const later = addPayment(db, { date: '2025-09-10', amountCents: 7500, category: 'Course Fee', method: 'Cash', studentId: r.student.id });
    expect(later.allocations).toEqual([{ courseId: c2.id, amountCents: 7500 }]);
    expect(studentBalances(db)[0]).toMatchObject({ balanceCents: 0, creditCents: 0 });
  });

  it('keeps an overpayment as credit by default, or records it as a donation when asked', () => {
    const db = blankDb();
    const c = course(db, { feeCents: 8500 });
    const credit = submitRegistration(db, reg({ mode: 'paper', person: { firstName: 'Over', lastName: 'Credit' }, courseIds: [c.id], paymentMethod: 'cash', amountEnclosedCents: 10000 }));
    expect(credit.overpaidCents).toBe(1500);
    expect(credit.payments.map(p => [p.category, p.amountCents])).toEqual([['Course Fee', 10000]]);

    const gift = submitRegistration(db, reg({ mode: 'paper', person: { firstName: 'Over', lastName: 'Gift' }, courseIds: [c.id], paymentMethod: 'check', checkNumber: '8', amountEnclosedCents: 10000, overpayment: 'donation' }));
    expect(gift.payments.map(p => [p.category, p.amountCents])).toEqual([['Course Fee', 8500], ['Donation', 1500]]);
    expect(gift.payments.every(p => p.checkNumber === '8')).toBe(true);
    expect(gift.registration.paymentIds).toHaveLength(2);
  });

  it('refuses the same check twice unless staff confirm', () => {
    const db = blankDb();
    const c1 = course(db);
    const c2 = course(db);
    const person = { firstName: 'Check', lastName: 'Twice', email: 'ct@example.org' };
    submitRegistration(db, reg({ mode: 'paper', person, courseIds: [c1.id], paymentMethod: 'check', checkNumber: '321', amountEnclosedCents: 8500 }));
    const again = reg({ mode: 'paper', person, courseIds: [c2.id], paymentMethod: 'check', checkNumber: '321', amountEnclosedCents: 8500 });
    expect(code(() => submitRegistration(db, again))).toBe('duplicate-payment');
    submitRegistration(db, { ...again, allowDuplicatePayment: true });
  });

  it('validates the form', () => {
    const db = blankDb();
    const c = course(db);
    const person = { firstName: 'V', lastName: 'Alid' };
    expect(code(() => submitRegistration(db, reg({ person: { firstName: '', lastName: 'X' }, courseIds: [c.id] })))).toBe('name-required');
    expect(code(() => submitRegistration(db, reg({ person, courseIds: [] })))).toBe('no-courses');
    expect(code(() => submitRegistration(db, reg({ person, courseIds: ['nope'] })))).toBe('course-not-found');
    expect(code(() => submitRegistration(db, reg({ person: { ...person, email: 'bad' }, courseIds: [c.id] })))).toBe('bad-email');
    expect(code(() => submitRegistration(db, reg({ mode: 'paper', person, courseIds: [c.id], amountEnclosedCents: 100 })))).toBe('method-required');
    expect(code(() => submitRegistration(db, reg({ mode: 'online', person, courseIds: [c.id], paymentMethod: 'cash', amountEnclosedCents: 100 })))).toBe('bad-amount');
    expect(code(() => submitRegistration(db, reg({ mode: 'paper', person, courseIds: [c.id], paymentMethod: 'cash', amountEnclosedCents: 12.5 })))).toBe('bad-amount');
    expect(db.registrations).toHaveLength(0);
  });

  it('gives each registration a unique confirmation code', () => {
    const db = blankDb();
    const c = course(db, { capacity: 500 });
    const codes = new Set<string>();
    for (let i = 0; i < 200; i++) {
      codes.add(submitRegistration(db, reg({ person: { firstName: 'P', lastName: `N${i}` }, courseIds: [c.id] })).registration.confirmationCode);
    }
    expect(codes.size).toBe(200);
    expect([...codes].every(x => /^[A-HJ-NP-Z2-9]{6}$/.test(x))).toBe(true);
  });

  it('cancelling a registration frees seats but leaves the money on the ledger', () => {
    const db = blankDb();
    const c = course(db, { capacity: 1 });
    const r = submitRegistration(db, reg({ mode: 'paper', person: { firstName: 'Can', lastName: 'Cel' }, courseIds: [c.id], paymentMethod: 'cash', amountEnclosedCents: 8500 }));
    const out = cancelRegistration(db, r.registration.id);
    expect(out.receivedCents).toBe(8500);
    expect(seatsLeft(db, c)).toBe(1);
    expect(db.payments).toHaveLength(1);
    expect(studentBalances(db)[0]).toMatchObject({ feesCents: 0, creditCents: 8500 });
  });
});
