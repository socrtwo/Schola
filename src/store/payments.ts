import { DomainError } from '../domain/errors';
import { allocateSequential, sumCents } from '../domain/money';
import { fullName, genId, isISODate, normalizeName } from '../domain/text';
import {
  PAYMENT_CATEGORIES, PAYMENT_METHODS,
  type Cents, type Db, type Payment, type PaymentAllocation, type PaymentCategory, type PaymentMethod,
} from '../domain/types';

/** What a payment counts for: its amount, or nothing once voided. */
export const effectiveCents = (p: Payment): Cents => (p.voided ? 0 : p.amountCents);

export interface CourseSplit {
  /** null = not tied to an offering (memberships, general donations, credit on account). */
  courseId: string | null;
  amountCents: Cents;
}

/**
 * How a payment divides between offerings. The parts always add up to the
 * payment's effective amount, so a report built from splits reconciles with
 * the ledger to the cent.
 */
export function courseSplits(p: Payment): CourseSplit[] {
  const amount = effectiveCents(p);
  if (amount === 0) return [];
  if (p.allocations && p.allocations.length > 0) {
    const parts: CourseSplit[] = p.allocations.map(a => ({ courseId: a.courseId, amountCents: a.amountCents }));
    const rest = amount - sumCents(parts.map(x => x.amountCents));
    if (rest !== 0) parts.push({ courseId: null, amountCents: rest });
    return parts;
  }
  return [{ courseId: p.courseId ?? null, amountCents: amount }];
}

export interface CourseDue {
  courseId: string;
  feeCents: Cents;
  paidCents: Cents;
  dueCents: Cents;
}

/** For one person: each active enrollment, what has been paid toward it, and what is still due. */
export function studentCourseDues(db: Db, studentId: string, ignorePaymentId?: string): CourseDue[] {
  const paid = new Map<string, Cents>();
  for (const p of db.payments) {
    if (p.studentId !== studentId || p.category !== 'Course Fee' || p.id === ignorePaymentId) continue;
    for (const part of courseSplits(p)) {
      if (part.courseId) paid.set(part.courseId, (paid.get(part.courseId) ?? 0) + part.amountCents);
    }
  }
  return db.enrollments
    .filter(e => e.studentId === studentId && e.status === 'enrolled')
    // Oldest enrollment first; ties keep the order in which they were recorded (sort is stable).
    .sort((a, b) => a.enrolledAt - b.enrolledAt)
    .map(e => {
      const paidCents = paid.get(e.courseId) ?? 0;
      return { courseId: e.courseId, feeCents: e.feeCents, paidCents, dueCents: Math.max(0, e.feeCents - paidCents) };
    });
}

export interface PaymentInput {
  date: string;
  amountCents: Cents;
  category: PaymentCategory;
  method: PaymentMethod;
  description?: string;
  studentId?: string;
  payerName?: string;
  /** For a payment that belongs to one offering. */
  courseId?: string;
  /** For a course-fee payment covering several offerings. Omit to divide it automatically. */
  allocations?: PaymentAllocation[];
  checkNumber?: string;
  externalId?: string;
  matchBasis?: Payment['matchBasis'];
}

export interface AddPaymentOptions {
  /** Staff confirmed that this really is a second payment, not the same one entered twice. */
  allowDuplicate?: boolean;
  id?: string;
  registrationId?: string;
  sessionId?: string;
  now?: number;
}

type Candidate = Pick<PaymentInput,
  'date' | 'amountCents' | 'category' | 'method' | 'checkNumber' | 'studentId' | 'payerName' | 'courseId' | 'externalId'>;

/**
 * Look for ledger entries that may be the same money entered twice.
 *  - `exact`: same external id, or the same check (number, payer and amount).
 *  - `possible`: same day, payer, amount, category and method. Worth a second look.
 */
export function findDuplicatePayments(db: Db, c: Candidate, ignoreId?: string): { exact: Payment[]; possible: Payment[] } {
  const who = (x: { studentId?: string; payerName?: string }): string =>
    x.studentId ? `id:${x.studentId}` : `name:${normalizeName(x.payerName ?? '')}`;
  const me = who(c);
  const check = (c.checkNumber ?? '').trim();
  const exact: Payment[] = [];
  const possible: Payment[] = [];
  for (const p of db.payments) {
    if (p.voided || p.id === ignoreId) continue;
    if (c.externalId && p.externalId === c.externalId) { exact.push(p); continue; }
    const sameCheck = c.method === 'Check' && check !== '' && p.method === 'Check' && (p.checkNumber ?? '') === check;
    if (sameCheck && who(p) === me) {
      (p.amountCents === c.amountCents ? exact : possible).push(p);
      continue;
    }
    if (p.sessionId || me === 'name:') continue;
    if (p.date === c.date && p.amountCents === c.amountCents && p.category === c.category
      && p.method === c.method && who(p) === me && (p.courseId ?? '') === (c.courseId ?? '')) {
      possible.push(p);
    }
  }
  return { exact, possible };
}

function validate(db: Db, input: PaymentInput, ignorePaymentId?: string) {
  if (!isISODate(input.date)) throw new DomainError('bad-date', 'Enter the date the payment was received.');
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents === 0) {
    throw new DomainError('bad-amount', 'Enter an amount other than zero.');
  }
  if (!PAYMENT_CATEGORIES.includes(input.category)) throw new DomainError('bad-category', 'Choose a category.');
  if (!PAYMENT_METHODS.includes(input.method)) throw new DomainError('bad-method', 'Choose how the money was paid.');
  const student = input.studentId ? db.students.find(s => s.id === input.studentId) : undefined;
  if (input.studentId && !student) throw new DomainError('student-not-found', 'That person is no longer in the directory.');
  if (input.courseId && !db.courses.some(c => c.id === input.courseId)) {
    throw new DomainError('course-not-found', 'That offering no longer exists.');
  }
  const checkNumber = input.method === 'Check' ? (input.checkNumber ?? '').trim() || undefined : undefined;
  const sign = Math.sign(input.amountCents);

  let allocations: PaymentAllocation[] | undefined;
  if (input.allocations && input.allocations.length > 0) {
    if (input.courseId) throw new DomainError('bad-allocation', 'Choose either one offering or a split between offerings, not both.');
    const merged = new Map<string, Cents>();
    for (const a of input.allocations) {
      if (!db.courses.some(c => c.id === a.courseId)) throw new DomainError('course-not-found', 'That offering no longer exists.');
      if (!Number.isSafeInteger(a.amountCents) || Math.sign(a.amountCents) !== sign) {
        throw new DomainError('bad-allocation', 'Each part of the split must be an amount in the same direction as the payment.');
      }
      merged.set(a.courseId, (merged.get(a.courseId) ?? 0) + a.amountCents);
    }
    allocations = [...merged].map(([courseId, amountCents]) => ({ courseId, amountCents }));
    if (Math.abs(sumCents(allocations.map(a => a.amountCents))) > Math.abs(input.amountCents)) {
      throw new DomainError('bad-allocation', 'The split between offerings adds up to more than the payment.');
    }
  } else if (input.category === 'Course Fee' && input.studentId && !input.courseId && input.amountCents > 0) {
    // Divide the money across what this person still owes, oldest enrollment first.
    const dues = studentCourseDues(db, input.studentId, ignorePaymentId).map(d => ({ key: d.courseId, dueCents: d.dueCents }));
    const { applied } = allocateSequential(input.amountCents, dues);
    if (applied.length > 0) allocations = applied.map(a => ({ courseId: a.key, amountCents: a.amountCents }));
  }

  return {
    date: input.date,
    amountCents: input.amountCents,
    category: input.category,
    method: input.method,
    description: (input.description ?? '').trim(),
    studentId: input.studentId || undefined,
    payerName: (input.payerName ?? '').trim() || (student ? fullName(student) : ''),
    courseId: input.courseId || undefined,
    allocations,
    checkNumber,
    externalId: (input.externalId ?? '').trim() || undefined,
    matchBasis: input.studentId ? (input.matchBasis ?? 'manual') : undefined,
  };
}

/** Add a line to the ledger. Refuses money that is already recorded unless staff confirm it. */
export function addPayment(db: Db, input: PaymentInput, opts: AddPaymentOptions = {}): Payment {
  const fields = validate(db, input);
  const dup = findDuplicatePayments(db, fields);
  const sameExternal = fields.externalId ? dup.exact.find(p => p.externalId === fields.externalId) : undefined;
  if (sameExternal) {
    throw new DomainError('duplicate-payment', 'This transaction has already been imported.', { duplicates: [sameExternal.id] });
  }
  if (dup.exact.length > 0 && !opts.allowDuplicate) {
    throw new DomainError('duplicate-payment',
      `This looks like a payment that is already recorded (check #${fields.checkNumber ?? ''} from ${fields.payerName || 'the same payer'}). ` +
      'It was not recorded a second time.',
      { duplicates: dup.exact.map(p => p.id) });
  }
  if (opts.id && db.payments.some(p => p.id === opts.id)) {
    throw new DomainError('duplicate-payment', 'This payment is already recorded.', { duplicates: [opts.id] });
  }
  const now = opts.now ?? Date.now();
  const payment: Payment = {
    id: opts.id ?? genId('pay-'), ...fields,
    registrationId: opts.registrationId, sessionId: opts.sessionId,
    createdAt: now, updatedAt: now,
  };
  db.payments.push(payment);
  return payment;
}

function batchOf(db: Db, p: Payment) {
  return p.batchId ? db.batches.find(b => b.id === p.batchId) : undefined;
}

function editable(db: Db, id: string): Payment {
  const p = db.payments.find(x => x.id === id);
  if (!p) throw new DomainError('not-found', 'That payment no longer exists.');
  if (p.sessionId) {
    throw new DomainError('managed-payment',
      'This entry comes from an attendance record. Change the door money or donations on the Class Rosters page instead.');
  }
  if (batchOf(db, p)?.status === 'reconciled') {
    throw new DomainError('batch-reconciled',
      'This payment is in a deposit the treasurer has already reconciled. Reopen that batch before changing it.');
  }
  return p;
}

/** Correct a ledger entry. Links to its registration, batch and import source are kept. */
export function updatePayment(db: Db, id: string, input: PaymentInput): Payment {
  const p = editable(db, id);
  if (p.voided) throw new DomainError('voided', 'This payment is voided. Restore it before editing.');
  const fields = validate(db, { ...input, externalId: p.externalId }, id);
  Object.assign(p, fields, { updatedAt: Date.now() });
  return p;
}

/** Cancel a ledger entry without erasing it. It stays visible, struck through, and counts as $0. */
export function voidPayment(db: Db, id: string, reason: string, now = Date.now()): Payment {
  const p = editable(db, id);
  const why = reason.trim();
  if (!why) throw new DomainError('reason-required', 'Say why this payment is being voided (for example "entered twice").');
  if (p.voided) return p;
  const batch = batchOf(db, p);
  if (batch) batch.paymentIds = batch.paymentIds.filter(x => x !== p.id);
  p.batchId = undefined;
  p.voided = true;
  p.voidReason = why;
  p.voidedAt = now;
  p.updatedAt = now;
  return p;
}

export function unvoidPayment(db: Db, id: string): Payment {
  const p = editable(db, id);
  if (!p.voided) return p;
  const dup = findDuplicatePayments(db, p, p.id);
  if (dup.exact.length > 0) {
    throw new DomainError('duplicate-payment', 'The same payment is already recorded, so this one stays voided.',
      { duplicates: dup.exact.map(x => x.id) });
  }
  p.voided = false;
  p.voidReason = undefined;
  p.voidedAt = undefined;
  p.updatedAt = Date.now();
  return p;
}

/** Newest first, for the ledger screen. */
export function sortedPayments(db: Db): Payment[] {
  return [...db.payments].sort((a, b) =>
    b.date.localeCompare(a.date) || b.createdAt - a.createdAt || b.id.localeCompare(a.id));
}

/**
 * Payments that are not tied to a directory record, or were tied by name
 * alone during an import, and so need a person to confirm who paid.
 */
export function paymentsNeedingReview(db: Db): Payment[] {
  return db.payments.filter(p =>
    !p.voided && !p.sessionId &&
    ((p.matchBasis === 'name-unique') || (!p.studentId && p.category === 'Course Fee')));
}
