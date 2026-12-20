/**
 * Money arithmetic for the payments, deposit batch and expense screens and the
 * reports. Pure functions over records: no store, no React, no dates from the
 * clock. Everything is integer cents.
 *
 * How a registration's balance is worked out:
 *   due      = registration.totalCents (0 once the registration is cancelled)
 *   paid     = payments of kind 'registration' or 'late-fee' tied to it
 *   refunded = payments of kind 'refund' tied to it (stored as negative amounts)
 *   balance  = due − (paid − refunded); above 0 the person owes, below 0 they
 *              have a credit (money to refund or carry over).
 * Corrections are offsetting entries (Payment.reversesPaymentId) of the same
 * kind, so they fall into the same sums without special cases. Donations,
 * membership dues, materials and door money tied to a registration are kept
 * apart ("other payments"): they are not part of what the registration costs.
 */
import type {
  Cents, Enrollment, Expense, ID, ISODate, Payment, PaymentKind, PaymentMethod, Presenter, Registration,
} from './model';

export const PAYMENT_METHODS: readonly PaymentMethod[] = ['check', 'cash', 'card', 'paypal', 'stripe', 'bank', 'other'];

/** Kinds of payment that count toward what a registration costs. */
export const REGISTRATION_KINDS: readonly PaymentKind[] = ['registration', 'late-fee', 'refund'];

/**
 * Presenter payments at or above this amount in one calendar year may need to
 * be reported to the IRS on Form 1099-NEC.
 *
 * For payments made in 2026 and later the 1099-NEC threshold is $2,000 (it may
 * be adjusted for inflation in later years); for payments made before 2026 it
 * was $600. Schola shows this as information only, not tax advice: staff
 * should confirm the current rule with their treasurer. Change this constant
 * (or pass `thresholdCents`) if the rule changes.
 */
export const REPORTING_THRESHOLD_CENTS: Cents = 200_000;
/** The threshold that applied to payments made before 2026 ($600). */
export const REPORTING_THRESHOLD_BEFORE_2026_CENTS: Cents = 60_000;

/** The reporting threshold for payments made in `year`. */
export function reportingThresholdCents(year: number): Cents {
  return year >= 2026 ? REPORTING_THRESHOLD_CENTS : REPORTING_THRESHOLD_BEFORE_2026_CENTS;
}

export function countsTowardRegistration(p: Pick<Payment, 'kind'>): boolean {
  return REGISTRATION_KINDS.includes(p.kind);
}

export interface Account {
  /** What is owed in total. */
  dueCents: Cents;
  /** Money received (registration fees and late fees, net of corrections). */
  paidCents: Cents;
  /** Money given back, as a positive number. */
  refundedCents: Cents;
  /** paid − refunded. */
  netPaidCents: Cents;
  /** due − netPaid: above 0 = still owed, below 0 = credit. */
  balanceCents: Cents;
}

function account(dueCents: Cents, payments: readonly Payment[]): Account {
  let paid = 0;
  let refunded = 0;
  for (const p of payments) {
    if (!countsTowardRegistration(p)) continue;
    if (p.kind === 'refund') refunded -= p.amountCents;
    else paid += p.amountCents;
  }
  const net = paid - refunded;
  return { dueCents, paidCents: paid, refundedCents: refunded, netPaidCents: net, balanceCents: dueCents - net };
}

/** What a registration costs while it stands; nothing once it is cancelled. */
export function registrationDueCents(r: Pick<Registration, 'status' | 'totalCents'>): Cents {
  return r.status === 'cancelled' ? 0 : r.totalCents;
}

function groupBy<T>(items: readonly T[], key: (t: T) => string | null | undefined): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    if (!k) continue;
    const list = out.get(k);
    if (list) list.push(it); else out.set(k, [it]);
  }
  return out;
}

/** Due, paid and balance of one registration. `payments` may hold anyone's payments. */
export function registrationAccount(r: Registration, payments: readonly Payment[]): Account {
  return account(registrationDueCents(r), payments.filter(p => p.registrationId === r.id));
}

/** Accounts of many registrations at once (payments are grouped once). */
export function registrationAccounts(registrations: readonly Registration[], payments: readonly Payment[]): Map<ID, Account> {
  const byReg = groupBy(payments, p => p.registrationId);
  const out = new Map<ID, Account>();
  for (const r of registrations) out.set(r.id, account(registrationDueCents(r), byReg.get(r.id) ?? []));
  return out;
}

export interface PersonAccount extends Account {
  /** Donations, membership, materials, door and other money from this person (not part of the balance). */
  otherPaymentsCents: Cents;
}

/**
 * Totals over every registration of one person, plus their other payments.
 * A registration fee recorded for the person without a registration still
 * counts toward their balance; a payment they made toward someone else's
 * registration (a spouse's) counts there, not here.
 */
export function personAccount(personId: ID, registrations: readonly Registration[], payments: readonly Payment[]): PersonAccount {
  const regs = registrations.filter(r => r.personId === personId);
  const regIds = new Set(regs.map(r => r.id));
  const due = regs.reduce((s, r) => s + registrationDueCents(r), 0);
  const toward: Payment[] = [];
  let other = 0;
  for (const p of payments) {
    const onOwn = !!p.registrationId && regIds.has(p.registrationId);
    const unattached = !p.registrationId && p.personId === personId;
    if (!onOwn && !unattached) continue;
    if (countsTowardRegistration(p)) toward.push(p); else other += p.amountCents;
  }
  return { ...account(due, toward), otherPaymentsCents: other };
}

export interface MethodLine { count: number; cents: Cents }
export interface MethodTotals {
  byMethod: Record<PaymentMethod, MethodLine>;
  count: number;
  totalCents: Cents;
}

/** Count and total of the payments for each method of payment. */
export function totalsByMethod(payments: readonly Payment[]): MethodTotals {
  const byMethod = Object.fromEntries(PAYMENT_METHODS.map(m => [m, { count: 0, cents: 0 }])) as Record<PaymentMethod, MethodLine>;
  let total = 0;
  for (const p of payments) {
    const line = byMethod[p.method] ?? byMethod.other;
    line.count += 1;
    line.cents += p.amountCents;
    total += p.amountCents;
  }
  return { byMethod, count: payments.length, totalCents: total };
}

/**
 * Term totals by method. A payment belongs to a term by its own termId, or
 * else by the term of its registration.
 */
export function termTotalsByMethod(
  termId: ID | null, payments: readonly Payment[], registrations: readonly Registration[] = [],
): MethodTotals {
  const regTerm = new Map(registrations.map(r => [r.id, r.termId]));
  return totalsByMethod(payments.filter(p => paymentTermId(p, regTerm) === termId));
}

/** The term a payment belongs to (its own, else its registration's). */
export function paymentTermId(p: Payment, regTerm: ReadonlyMap<ID, ID | null>): ID | null {
  if (p.termId) return p.termId;
  return p.registrationId ? regTerm.get(p.registrationId) ?? null : null;
}

/** Ids of payments that a later correcting entry cancels out. */
export function reversedPaymentIds(payments: readonly Payment[]): Set<ID> {
  const out = new Set<ID>();
  for (const p of payments) if (p.reversesPaymentId) out.add(p.reversesPaymentId);
  return out;
}

/**
 * Money that goes to the bank in a deposit batch: checks and cash received
 * (not refunds paid out, not correcting entries, not payments a correction
 * cancelled out).
 */
export function isDepositable(p: Payment, reversed: ReadonlySet<ID>): boolean {
  return (p.method === 'check' || p.method === 'cash')
    && p.amountCents > 0
    && p.kind !== 'refund'
    && !p.reversesPaymentId
    && !reversed.has(p.id);
}

/** Checks and cash not yet in any deposit batch, oldest first. */
export function undepositedPayments(payments: readonly Payment[]): Payment[] {
  const reversed = reversedPaymentIds(payments);
  return payments
    .filter(p => p.batchId === null && isDepositable(p, reversed))
    .sort((a, b) => (a.receivedOn < b.receivedOn ? -1 : a.receivedOn > b.receivedOn ? 1 : a.createdAt.localeCompare(b.createdAt)));
}

/** Checks not yet in any deposit batch. */
export function unbatchedChecks(payments: readonly Payment[]): Payment[] {
  return undepositedPayments(payments).filter(p => p.method === 'check');
}

export interface BatchTotals {
  checkCount: number;
  checkCents: Cents;
  cashCount: number;
  cashCents: Cents;
  /** Anything else that ended up in the batch. */
  otherCount: number;
  otherCents: Cents;
  count: number;
  /** What the deposit should come to. */
  expectedCents: Cents;
}

export function batchTotals(paymentsInBatch: readonly Payment[]): BatchTotals {
  const t: BatchTotals = { checkCount: 0, checkCents: 0, cashCount: 0, cashCents: 0, otherCount: 0, otherCents: 0, count: 0, expectedCents: 0 };
  for (const p of paymentsInBatch) {
    if (p.method === 'check') { t.checkCount++; t.checkCents += p.amountCents; }
    else if (p.method === 'cash') { t.cashCount++; t.cashCents += p.amountCents; }
    else { t.otherCount++; t.otherCents += p.amountCents; }
    t.count++;
    t.expectedCents += p.amountCents;
  }
  return t;
}

/** Counted minus expected: 0 = matches, below 0 = short, above 0 = over. */
export function batchDifferenceCents(countedCents: Cents, expectedCents: Cents): Cents {
  return countedCents - expectedCents;
}

export function normalizeCheckNumber(n: string | undefined): string {
  return String(n ?? '').trim().replace(/^#/, '').replace(/^0+(?=\d)/, '').toLowerCase();
}

export interface PaymentDraft {
  personId: ID | null;
  method: PaymentMethod;
  amountCents: Cents;
  receivedOn: ISODate;
  checkNumber?: string;
}

export interface DuplicateHit {
  payment: Payment;
  reason: 'same-check' | 'same-person-day';
}

/**
 * Payments already recorded that look like the one about to be recorded:
 * the same check number and amount, or the same person, amount and day.
 * Correcting entries and payments already cancelled out are ignored.
 * A warning only: staff decide.
 */
export function likelyDuplicatePayments(existing: readonly Payment[], draft: PaymentDraft): DuplicateHit[] {
  const reversed = reversedPaymentIds(existing);
  const check = draft.method === 'check' ? normalizeCheckNumber(draft.checkNumber) : '';
  const out: DuplicateHit[] = [];
  for (const p of existing) {
    if (p.reversesPaymentId || reversed.has(p.id)) continue;
    if (p.amountCents !== draft.amountCents) continue;
    if (check && p.method === 'check' && normalizeCheckNumber(p.checkNumber) === check
      && (p.personId === draft.personId || !p.personId || !draft.personId)) {
      out.push({ payment: p, reason: 'same-check' });
    } else if (draft.personId && p.personId === draft.personId && p.receivedOn === draft.receivedOn) {
      out.push({ payment: p, reason: 'same-person-day' });
    }
  }
  return out;
}

/** 2026 for '2026-03-14'; NaN when the date is missing. */
export function yearOf(date: ISODate | null | undefined): number {
  return date ? Number(date.slice(0, 4)) : NaN;
}

export interface PresenterYearTotal {
  presenterId: ID;
  presenterName: string;
  year: number;
  /** Paid in that calendar year (expenses with a paid date). */
  totalCents: Cents;
  count: number;
  taxFormOnFile: boolean;
  thresholdCents: Cents;
  /** At or above the threshold for that year. */
  atOrOverThreshold: boolean;
}

/**
 * Money paid to each presenter in each calendar year (by paid date). Unpaid
 * expenses (no paid date) are left out. Sorted by year (newest first), then name.
 */
export function presenterYearTotals(
  expenses: readonly Expense[],
  presenters: readonly Pick<Presenter, 'id' | 'name' | 'taxFormOnFile'>[],
  opts: { thresholdCents?: Cents } = {},
): PresenterYearTotal[] {
  const byId = new Map(presenters.map(p => [p.id, p]));
  const totals = new Map<string, PresenterYearTotal>();
  for (const e of expenses) {
    if (!e.presenterId || !e.paidOn) continue;
    const year = yearOf(e.paidOn);
    if (!Number.isFinite(year)) continue;
    const key = `${e.presenterId}\u0000${year}`;
    let t = totals.get(key);
    if (!t) {
      const p = byId.get(e.presenterId);
      const threshold = opts.thresholdCents ?? reportingThresholdCents(year);
      t = {
        presenterId: e.presenterId, presenterName: p?.name ?? e.payee ?? 'Unknown presenter', year,
        totalCents: 0, count: 0, taxFormOnFile: p?.taxFormOnFile ?? false, thresholdCents: threshold, atOrOverThreshold: false,
      };
      totals.set(key, t);
    }
    t.totalCents += e.amountCents;
    t.count += 1;
  }
  const list = [...totals.values()];
  for (const t of list) t.atOrOverThreshold = t.totalCents >= t.thresholdCents;
  return list.sort((a, b) => b.year - a.year || a.presenterName.localeCompare(b.presenterName));
}

export interface OfferingFinance {
  offeringId: ID;
  /** People holding a place (status 'enrolled'). */
  enrolledCount: number;
  /** Sum of the prices of those places: what registrants were charged for this offering. */
  enrollmentFeesCents: Cents;
  /** Payments recorded against the offering itself (door admission and the like). */
  directPaymentsCents: Cents;
  incomeCents: Cents;
  /** Expenses recorded against the offering, paid or not. */
  expensesCents: Cents;
  paidExpensesCents: Cents;
  netCents: Cents;
}

/**
 * Income against expenses for each offering. Registration payments usually
 * cover several offerings at once, so income is counted from the enrollment
 * prices rather than from the payments, plus any payment tied to the offering
 * itself (door money).
 */
export function offeringFinances(
  offeringIds: readonly ID[],
  enrollments: readonly Enrollment[],
  payments: readonly Payment[],
  expenses: readonly Expense[],
): Map<ID, OfferingFinance> {
  const out = new Map<ID, OfferingFinance>();
  for (const id of offeringIds) {
    out.set(id, {
      offeringId: id, enrolledCount: 0, enrollmentFeesCents: 0, directPaymentsCents: 0, incomeCents: 0,
      expensesCents: 0, paidExpensesCents: 0, netCents: 0,
    });
  }
  for (const e of enrollments) {
    const f = out.get(e.offeringId);
    if (!f || e.status !== 'enrolled') continue;
    f.enrolledCount += 1;
    f.enrollmentFeesCents += e.priceCents;
  }
  for (const p of payments) {
    const f = p.offeringId ? out.get(p.offeringId) : undefined;
    if (!f || p.registrationId) continue;
    f.directPaymentsCents += p.amountCents;
  }
  for (const x of expenses) {
    const f = x.offeringId ? out.get(x.offeringId) : undefined;
    if (!f) continue;
    f.expensesCents += x.amountCents;
    if (x.paidOn) f.paidExpensesCents += x.amountCents;
  }
  for (const f of out.values()) {
    f.incomeCents = f.enrollmentFeesCents + f.directPaymentsCents;
    f.netCents = f.incomeCents - f.expensesCents;
  }
  return out;
}
