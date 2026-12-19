import { describe, expect, it } from 'vitest';
import { demoCourses, demoStudents, demoTransactions } from '../../src/data/demoData';
import { sumCents } from '../../src/domain/money';
import { PAYMENT_CATEGORIES } from '../../src/domain/types';
import {
  balanceTotals, donations, ledgerTotals, reconcile, revenueByCourse, revenueByMonth, studentBalances,
} from '../../src/reports/finance';
import { buildDemoDb } from '../../src/store/demo';
import { integrityWarnings, validateDbShape } from '../../src/store/integrity';
import { addPayment, courseSplits, voidPayment } from '../../src/store/payments';
import { submitRegistration } from '../../src/store/registrations';
import { saveSession } from '../../src/store/attendance';
import { blankDb, course, student } from '../helpers/fixtures';

/**
 * Regression: v1.3 reports showed $2,005 of revenue against a ledger of
 * $2,280, because course fees were matched by words in the description
 * ("Tech for Life" never matched "Technology for Everyday Life") and
 * memberships, materials and fees were left out altogether.
 */
describe('the demonstration ledger reconciles with every report', () => {
  const db = buildDemoDb('test');

  it('is a valid, internally consistent database', () => {
    expect(validateDbShape(db)).toEqual([]);
    expect(integrityWarnings(db)).toEqual([]);
    expect(db.payments).toHaveLength(demoTransactions.length);
    expect(db.students).toHaveLength(demoStudents.length);
    expect(db.courses).toHaveLength(demoCourses.length);
  });

  it('totals $2,280.00, of which $1,895.00 is course fees', () => {
    const t = ledgerTotals(db);
    expect(t.totalCents).toBe(228000);
    expect(t.byCategory['Course Fee']).toBe(189500);
    expect(t.byCategory.Membership).toBe(10000);
    expect(t.byCategory.Donation).toBe(20000);
    expect(t.byCategory.Materials).toBe(7000);
    expect(t.byCategory.Fee).toBe(1500);
    expect(sumCents(Object.values(t.byCategory))).toBe(228000);
    expect(sumCents(Object.values(t.byMethod))).toBe(228000);
  });

  it('reports revenue by offering that adds up to the ledger, not $2,005', () => {
    const r = revenueByCourse(db);
    expect(r.totalCents).toBe(228000);
    expect(r.totalCents).not.toBe(200500);
    const fees = sumCents(r.rows.map(x => x.byCategory['Course Fee']));
    expect(fees + r.unattributed['Course Fee']).toBe(189500);
    expect(r.unattributed['Course Fee']).toBe(0); // every demo course fee names its offering
  });

  it('attributes "Tech for Life" payments to the technology course by id', () => {
    const tech = db.payments.filter(p => /tech for life/i.test(p.description));
    expect(tech.length).toBeGreaterThan(0);
    expect(tech.every(p => p.courseId === 'TK-06')).toBe(true);
    const row = revenueByCourse(db).rows.find(x => x.course.id === 'TK-06')!;
    expect(row.byCategory['Course Fee']).toBe(sumCents(tech.filter(p => p.category === 'Course Fee').map(p => p.amountCents)));
    expect(row.byCategory['Course Fee']).toBe(9000);
  });

  it('passes every reconciliation check', () => {
    const rec = reconcile(db);
    expect(rec.ledgerCents).toBe(228000);
    expect(rec.checks.length).toBeGreaterThanOrEqual(6);
    for (const c of rec.checks) expect(c, c.name).toMatchObject({ ok: true, actualCents: 228000 });
    expect(rec.ok).toBe(true);
  });

  it('breaks down by month without losing anything', () => {
    expect(sumCents(revenueByMonth(db).map(m => m.totalCents))).toBe(228000);
  });

  it('reports donations from the ledger', () => {
    expect(donations(db).totalCents).toBe(20000);
  });

  it('links every demo payment to a person by id', () => {
    const ids = new Set(db.students.map(s => s.id));
    expect(db.payments.every(p => p.studentId && ids.has(p.studentId))).toBe(true);
  });
});

describe('reports keep reconciling as the ledger changes', () => {
  function busyDb() {
    const db = blankDb();
    const a = course(db, { title: 'Art', feeCents: 8500 });
    const b = course(db, { title: 'Bridge', feeCents: 9000 });
    const pat = student(db, 'Pat', 'Smith', { email: 'pat@example.org' });
    // One check covering two classes, underpaid.
    submitRegistration(db, {
      mode: 'paper', person: { firstName: 'Pat', lastName: 'Smith', email: 'pat@example.org' },
      courseIds: [a.id, b.id], paymentMethod: 'check', amountEnclosedCents: 10000, checkNumber: '1001',
    });
    // Overpayment kept as credit.
    submitRegistration(db, {
      mode: 'paper', person: { firstName: 'Lee', lastName: 'Wong', phone: '555-555-0111' },
      courseIds: [a.id], paymentMethod: 'cash', amountEnclosedCents: 10000,
    });
    // Overpayment given as a donation.
    submitRegistration(db, {
      mode: 'paper', person: { firstName: 'Sam', lastName: 'Diaz', email: 'sam@example.org' },
      courseIds: [b.id], paymentMethod: 'check', amountEnclosedCents: 10000, checkNumber: '77', overpayment: 'donation',
    });
    addPayment(db, { date: '2025-09-01', amountCents: 2500, category: 'Membership', method: 'Cash', studentId: pat.id });
    addPayment(db, { date: '2025-09-03', amountCents: -1500, category: 'Course Fee', method: 'Check', studentId: pat.id, courseId: b.id, description: 'Refund' });
    const mistake = addPayment(db, { date: '2025-09-04', amountCents: 99900, category: 'Donation', method: 'Cash', payerName: 'Typo' });
    voidPayment(db, mistake.id, 'entered in error');
    saveSession(db, { courseId: a.id, sessionDate: '2025-09-02', presentStudentIds: [pat.id], doorCount: 3, doorRevenueCents: 3000, donationsCents: 1250 });
    return { db, a, b, pat };
  }

  it('adds up to the cent with split, partial, refunded, voided and door payments', () => {
    const { db } = busyDb();
    const expected = 10000 + 10000 + 10000 + 2500 - 1500 + 3000 + 1250;
    expect(ledgerTotals(db).totalCents).toBe(expected);
    const rec = reconcile(db);
    expect(rec.ok).toBe(true);
    expect(rec.ledgerCents).toBe(expected);
    expect(ledgerTotals(db).voidedCount).toBe(1);
  });

  it('splits one check across offerings and keeps the remainder visible', () => {
    const { db, a, b } = busyDb();
    const r = revenueByCourse(db);
    const art = r.rows.find(x => x.course.id === a.id)!;
    const bridge = r.rows.find(x => x.course.id === b.id)!;
    // Pat's $100 check: $85 to Art, $15 to Bridge. Lee: $85 to Art, $15 credit. Sam: $90 to Bridge.
    expect(art.byCategory['Course Fee']).toBe(8500 + 8500);
    expect(bridge.byCategory['Course Fee']).toBe(1500 + 9000 - 1500);
    expect(r.unattributed['Course Fee']).toBe(1500); // Lee's credit
    expect(r.unattributed.Donation).toBe(1000);      // Sam's extra $10
    expect(art.byCategory.Door).toBe(3000);
    expect(art.byCategory.Donation).toBe(1250);
    expect(art.feesOutstandingCents).toBe(0);
    expect(bridge.feesOutstandingCents).toBe(9000 * 2 - 9000);
  });

  it('every payment divides exactly into its parts', () => {
    const { db } = busyDb();
    for (const p of db.payments) {
      expect(sumCents(courseSplits(p).map(s => s.amountCents)), p.id).toBe(p.voided ? 0 : p.amountCents);
    }
  });

  it('computes balances per person: underpaid, credit, settled', () => {
    const { db } = busyDb();
    const rows = studentBalances(db);
    const by = (last: string) => rows.find(r => r.student.lastName === last)!;
    expect(by('Smith')).toMatchObject({ feesCents: 17500, paidCents: 8500, balanceCents: 9000, creditCents: 0 });
    expect(by('Wong')).toMatchObject({ feesCents: 8500, paidCents: 10000, balanceCents: 0, creditCents: 1500 });
    expect(by('Diaz')).toMatchObject({ feesCents: 9000, paidCents: 9000, balanceCents: 0, creditCents: 0 });
    const totals = balanceTotals(db);
    expect(totals.outstandingCents).toBe(9000);
    expect(totals.creditCents).toBe(1500);
    expect(totals.unlinkedCourseFeeCents).toBe(0);
  });

  it('a membership or donation does not pay for a class', () => {
    const { db, pat } = busyDb();
    const before = studentBalances(db).find(r => r.student.id === pat.id)!.balanceCents;
    addPayment(db, { date: '2025-09-05', amountCents: 50000, category: 'Donation', method: 'Check', studentId: pat.id, checkNumber: '9' });
    expect(studentBalances(db).find(r => r.student.id === pat.id)!.balanceCents).toBe(before);
  });

  it('honours a date range and still reconciles inside it', () => {
    const { db } = busyDb();
    const range = { from: '2025-09-02', to: '2025-09-03' };
    const rec = reconcile(db, range);
    expect(rec.ok).toBe(true);
    expect(rec.ledgerCents).toBe(3000 + 1250 - 1500);
  });

  it('covers every category in the breakdowns', () => {
    const { db } = busyDb();
    const r = revenueByCourse(db);
    for (const c of PAYMENT_CATEGORIES) {
      const viaRows = sumCents(r.rows.map(x => x.byCategory[c])) + r.unattributed[c];
      expect(viaRows, c).toBe(ledgerTotals(db).byCategory[c]);
    }
  });
});
