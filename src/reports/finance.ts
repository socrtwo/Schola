import { sumCents } from '../domain/money';
import { sortKey } from '../domain/text';
import {
  PAYMENT_CATEGORIES, PAYMENT_METHODS,
  type Cents, type Course, type Db, type Payment, type PaymentCategory, type PaymentMethod, type Student,
} from '../domain/types';
import { courseSplits, effectiveCents } from '../store/payments';

/**
 * Financial reports. Every figure here is derived from the ledger
 * (`db.payments`) and nothing else, and every breakdown adds up to the ledger
 * total. `reconcile()` proves it and is shown on the Reports screen.
 */

export interface DateRange { from?: string; to?: string }

export function inRange(p: Payment, range?: DateRange): boolean {
  if (!range) return true;
  if (range.from && p.date < range.from) return false;
  if (range.to && p.date > range.to) return false;
  return true;
}

function zeroed<K extends string>(keys: readonly K[]): Record<K, Cents> {
  return Object.fromEntries(keys.map(k => [k, 0])) as Record<K, Cents>;
}

export interface LedgerTotals {
  totalCents: Cents;
  byCategory: Record<PaymentCategory, Cents>;
  byMethod: Record<PaymentMethod, Cents>;
  /** Entries that count (not voided). */
  count: number;
  voidedCount: number;
  /** Money received (positive entries) and money returned (refunds), separately. */
  receivedCents: Cents;
  refundedCents: Cents;
}

/** Straight totals of the ledger. This is the figure every report must agree with. */
export function ledgerTotals(db: Db, range?: DateRange): LedgerTotals {
  const t: LedgerTotals = {
    totalCents: 0, byCategory: zeroed(PAYMENT_CATEGORIES), byMethod: zeroed(PAYMENT_METHODS),
    count: 0, voidedCount: 0, receivedCents: 0, refundedCents: 0,
  };
  for (const p of db.payments) {
    if (!inRange(p, range)) continue;
    if (p.voided) { t.voidedCount++; continue; }
    t.count++;
    t.totalCents += p.amountCents;
    t.byCategory[p.category] = (t.byCategory[p.category] ?? 0) + p.amountCents;
    t.byMethod[p.method] = (t.byMethod[p.method] ?? 0) + p.amountCents;
    if (p.amountCents >= 0) t.receivedCents += p.amountCents; else t.refundedCents += -p.amountCents;
  }
  return t;
}

export interface CourseRevenueRow {
  course: Course;
  /** Active enrollments. */
  enrolled: number;
  /** Fees charged to the people currently enrolled. */
  feesChargedCents: Cents;
  byCategory: Record<PaymentCategory, Cents>;
  /** Everything the ledger attributes to this offering. */
  totalCents: Cents;
  /** Course fees charged but not yet received (never negative). */
  feesOutstandingCents: Cents;
}

export interface RevenueReport {
  rows: CourseRevenueRow[];
  /** Money not tied to any offering (memberships, general donations, credit on account), by category. */
  unattributed: Record<PaymentCategory, Cents>;
  unattributedCents: Cents;
  /** Sum of every row plus the unattributed money. Equals the ledger total. */
  totalCents: Cents;
}

/**
 * Revenue by offering, built from the stable course ids recorded on each
 * payment (never from matching words in a description).
 */
export function revenueByCourse(db: Db, range?: DateRange): RevenueReport {
  const rows = new Map<string, CourseRevenueRow>();
  for (const course of db.courses) {
    const active = db.enrollments.filter(e => e.courseId === course.id && e.status === 'enrolled');
    rows.set(course.id, {
      course, enrolled: active.length, feesChargedCents: sumCents(active.map(e => e.feeCents)),
      byCategory: zeroed(PAYMENT_CATEGORIES), totalCents: 0, feesOutstandingCents: 0,
    });
  }
  const unattributed = zeroed(PAYMENT_CATEGORIES);
  for (const p of db.payments) {
    if (!inRange(p, range)) continue;
    for (const part of courseSplits(p)) {
      const row = part.courseId ? rows.get(part.courseId) : undefined;
      if (row) {
        row.byCategory[p.category] += part.amountCents;
        row.totalCents += part.amountCents;
      } else {
        unattributed[p.category] += part.amountCents;
      }
    }
  }
  for (const row of rows.values()) {
    row.feesOutstandingCents = Math.max(0, row.feesChargedCents - row.byCategory['Course Fee']);
  }
  const list = [...rows.values()];
  const unattributedCents = sumCents(Object.values(unattributed));
  return {
    rows: list, unattributed, unattributedCents,
    totalCents: sumCents(list.map(r => r.totalCents)) + unattributedCents,
  };
}

export interface MonthRow { month: string; totalCents: Cents; byCategory: Record<PaymentCategory, Cents> }

/** Ledger totals per calendar month (YYYY-MM), oldest first. */
export function revenueByMonth(db: Db, range?: DateRange): MonthRow[] {
  const months = new Map<string, MonthRow>();
  for (const p of db.payments) {
    if (p.voided || !inRange(p, range)) continue;
    const month = p.date.slice(0, 7);
    const row = months.get(month) ?? { month, totalCents: 0, byCategory: zeroed(PAYMENT_CATEGORIES) };
    row.totalCents += p.amountCents;
    row.byCategory[p.category] += p.amountCents;
    months.set(month, row);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export interface ReconciliationCheck {
  name: string;
  expectedCents: Cents;
  actualCents: Cents;
  ok: boolean;
}

/**
 * Independent cross-checks that each report adds up to the ledger. Any
 * failure means a report is wrong and must not be trusted.
 */
export function reconcile(db: Db, range?: DateRange): { ok: boolean; ledgerCents: Cents; checks: ReconciliationCheck[] } {
  const ledgerCents = sumCents(db.payments.filter(p => inRange(p, range)).map(effectiveCents));
  const totals = ledgerTotals(db, range);
  const revenue = revenueByCourse(db, range);
  const months = revenueByMonth(db, range);
  const check = (name: string, actualCents: Cents): ReconciliationCheck =>
    ({ name, expectedCents: ledgerCents, actualCents, ok: actualCents === ledgerCents });
  const checks = [
    check('Ledger total', totals.totalCents),
    check('Totals by category', sumCents(Object.values(totals.byCategory))),
    check('Totals by payment method', sumCents(Object.values(totals.byMethod))),
    check('Received less refunds', totals.receivedCents - totals.refundedCents),
    check('Revenue by offering plus unattributed', revenue.totalCents),
    check('Course fees by offering plus unattributed',
      sumCents(revenue.rows.map(r => r.byCategory['Course Fee'])) + revenue.unattributed['Course Fee']
      + sumCents(PAYMENT_CATEGORIES.filter(c => c !== 'Course Fee').map(c => totals.byCategory[c]))),
    check('Totals by month', sumCents(months.map(m => m.totalCents))),
  ];
  return { ok: checks.every(c => c.ok), ledgerCents, checks };
}

export interface BalanceRow {
  student: Student;
  /** Fees for current enrollments. */
  feesCents: Cents;
  /** Course-fee payments received (refunds deducted). */
  paidCents: Cents;
  /** Positive: still owed. Zero: settled. */
  balanceCents: Cents;
  /** Money paid beyond the fees (a credit on account). */
  creditCents: Cents;
  courses: { course: Course; feeCents: Cents }[];
}

/**
 * What each person owes, by stable student id. Two people with the same name
 * are two rows. Only course-fee payments reduce a balance: a donation or a
 * membership does not pay for a class.
 */
export function studentBalances(db: Db): BalanceRow[] {
  const courseById = new Map(db.courses.map(c => [c.id, c]));
  const rows = new Map<string, BalanceRow>();
  const rowFor = (student: Student): BalanceRow => {
    let row = rows.get(student.id);
    if (!row) {
      row = { student, feesCents: 0, paidCents: 0, balanceCents: 0, creditCents: 0, courses: [] };
      rows.set(student.id, row);
    }
    return row;
  };
  const studentById = new Map(db.students.map(s => [s.id, s]));
  for (const e of db.enrollments) {
    if (e.status !== 'enrolled') continue;
    const student = studentById.get(e.studentId);
    const course = courseById.get(e.courseId);
    if (!student || !course) continue;
    const row = rowFor(student);
    row.feesCents += e.feeCents;
    row.courses.push({ course, feeCents: e.feeCents });
  }
  for (const p of db.payments) {
    if (p.voided || p.category !== 'Course Fee' || !p.studentId) continue;
    const student = studentById.get(p.studentId);
    if (student) rowFor(student).paidCents += p.amountCents;
  }
  for (const row of rows.values()) {
    row.balanceCents = Math.max(0, row.feesCents - row.paidCents);
    row.creditCents = Math.max(0, row.paidCents - row.feesCents);
  }
  return [...rows.values()].sort((a, b) =>
    sortKey(a.student).localeCompare(sortKey(b.student)) || a.student.id.localeCompare(b.student.id));
}

export interface BalanceTotals {
  feesCents: Cents;
  paidCents: Cents;
  outstandingCents: Cents;
  creditCents: Cents;
  /** Course-fee money on the ledger that is not linked to any person in the directory. */
  unlinkedCourseFeeCents: Cents;
}

export function balanceTotals(db: Db): BalanceTotals {
  const rows = studentBalances(db);
  const known = new Set(db.students.map(s => s.id));
  return {
    feesCents: sumCents(rows.map(r => r.feesCents)),
    paidCents: sumCents(rows.map(r => r.paidCents)),
    outstandingCents: sumCents(rows.map(r => r.balanceCents)),
    creditCents: sumCents(rows.map(r => r.creditCents)),
    unlinkedCourseFeeCents: sumCents(db.payments
      .filter(p => !p.voided && p.category === 'Course Fee' && !(p.studentId && known.has(p.studentId)))
      .map(p => p.amountCents)),
  };
}

/** Donations on the ledger, newest first, with a total. */
export function donations(db: Db, range?: DateRange): { rows: Payment[]; totalCents: Cents } {
  const rows = db.payments
    .filter(p => !p.voided && p.category === 'Donation' && inRange(p, range))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  return { rows, totalCents: sumCents(rows.map(p => p.amountCents)) };
}
