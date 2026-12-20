import { allocateSequential, formatCents } from '../../domain/money';
import { formatDate } from '../../domain/text';
import type { Cents, CheckBatch, Db, Payment, PaymentAllocation } from '../../domain/types';
import { studentCourseDues, type PaymentInput } from '../../store/payments';
import { studentById } from '../../store/students';
import { personName } from '../people/shared';

/** Wording and small calculations shared by the ledger table, the payment form and the review list. */

/** Who paid, as staff should see it: the directory name when linked, otherwise the name as written. */
export function payerLabel(db: Db, p: Payment): string {
  const s = studentById(db, p.studentId);
  return s ? personName(s) : p.payerName || 'No name given';
}

/** One line that identifies an entry: "Sep 2, 2025 · Pat Smith · $85.00 · Check #1234 · Course Fee". */
export function paymentLine(db: Db, p: Payment): string {
  return [
    formatDate(p.date), payerLabel(db, p), formatCents(p.amountCents),
    p.method === 'Check' && p.checkNumber ? `Check #${p.checkNumber}` : p.method,
    p.category, p.description,
  ].filter(Boolean).join(' · ');
}

export function batchOf(db: Db, p: Payment): CheckBatch | undefined {
  return p.batchId ? db.batches.find(b => b.id === p.batchId) : undefined;
}

export type Lock = { kind: 'attendance' } | { kind: 'reconciled'; batch: CheckBatch };

/** Why an entry cannot be changed from the ledger, if it cannot. Mirrors the rules in store/payments. */
export function lockOf(db: Db, p: Payment): Lock | null {
  if (p.sessionId) return { kind: 'attendance' };
  const batch = batchOf(db, p);
  return batch?.status === 'reconciled' ? { kind: 'reconciled', batch } : null;
}

/** How Schola would divide a course-fee payment across what a person still owes (oldest enrollment first). */
export function autoSplit(db: Db, studentId: string, amountCents: Cents, ignorePaymentId?: string): {
  allocations: PaymentAllocation[]; remainderCents: Cents;
} {
  const dues = studentCourseDues(db, studentId, ignorePaymentId).map(d => ({ key: d.courseId, dueCents: d.dueCents }));
  const { applied, remainderCents } = allocateSequential(amountCents, dues);
  return { allocations: applied.map(a => ({ courseId: a.key, amountCents: a.amountCents })), remainderCents };
}

/**
 * True when an entry's split between classes is exactly what Schola would
 * work out itself. Such a split can safely be worked out again after an edit;
 * any other split was entered or imported on purpose and must be kept.
 */
export function isAutoSplit(db: Db, p: Payment): boolean {
  if (!p.allocations?.length || p.courseId || !p.studentId || p.category !== 'Course Fee' || p.amountCents <= 0) return false;
  const auto = autoSplit(db, p.studentId, p.amountCents, p.id).allocations;
  return auto.length === p.allocations.length
    && auto.every((a, i) => a.courseId === p.allocations![i].courseId && a.amountCents === p.allocations![i].amountCents);
}

/**
 * An existing entry in the shape `updatePayment` expects, so one detail can
 * be changed and everything else kept exactly as it is.
 */
export function inputFromPayment(db: Db, p: Payment): PaymentInput {
  return {
    date: p.date, amountCents: p.amountCents, category: p.category, method: p.method, description: p.description,
    studentId: p.studentId, payerName: p.payerName, courseId: p.courseId,
    allocations: p.courseId || isAutoSplit(db, p) ? undefined : p.allocations,
    checkNumber: p.checkNumber, matchBasis: p.matchBasis,
  };
}
