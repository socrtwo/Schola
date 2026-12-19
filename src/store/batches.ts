import { DomainError } from '../domain/errors';
import { sumCents } from '../domain/money';
import { genId, isISODate } from '../domain/text';
import type { Cents, CheckBatch, Db, Payment } from '../domain/types';

/** Checks and cash on the ledger that have not yet been handed to the treasurer. */
export function batchablePayments(db: Db): Payment[] {
  return db.payments
    .filter(p => !p.voided && !p.batchId && p.amountCents > 0 && (p.method === 'Check' || p.method === 'Cash'))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

export interface BatchInput {
  label?: string;
  preparedBy: string;
  notes?: string;
  paymentIds: string[];
}

function defaultLabel(now: number): string {
  return `Batch ${new Date(now).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

/** Group payments into a deposit batch. A payment can be in only one batch. */
export function createBatch(db: Db, input: BatchInput, now = Date.now()): CheckBatch {
  const ids = [...new Set(input.paymentIds)];
  if (ids.length === 0) throw new DomainError('empty-batch', 'Select at least one payment for the batch.');
  if (!input.preparedBy.trim()) throw new DomainError('preparer-required', 'Enter the name of the person preparing the batch.');
  const batch: CheckBatch = {
    id: genId('batch-'), label: input.label?.trim() || defaultLabel(now),
    preparedBy: input.preparedBy.trim(), preparedAt: now,
    notes: input.notes?.trim() || undefined, paymentIds: ids, status: 'open',
  };
  for (const id of ids) {
    const p = db.payments.find(x => x.id === id);
    if (!p) throw new DomainError('not-found', 'One of the selected payments no longer exists.');
    if (p.voided) throw new DomainError('voided', 'One of the selected payments has been voided.');
    if (p.batchId) throw new DomainError('already-batched', `The payment from ${p.payerName || 'this payer'} is already in another batch.`);
    p.batchId = batch.id;
  }
  db.batches.push(batch);
  db.settings.preparerName = batch.preparedBy;
  return batch;
}

function openBatch(db: Db, id: string): CheckBatch {
  const b = db.batches.find(x => x.id === id);
  if (!b) throw new DomainError('not-found', 'That batch no longer exists.');
  if (b.status === 'reconciled') {
    throw new DomainError('batch-reconciled', 'This batch has been reconciled. Reopen it before changing it.');
  }
  return b;
}

/** Undo a batch that has not been reconciled; its payments become available again. */
export function deleteBatch(db: Db, id: string): void {
  const b = openBatch(db, id);
  for (const p of db.payments) if (p.batchId === b.id) p.batchId = undefined;
  db.batches = db.batches.filter(x => x.id !== id);
}

export function removeFromBatch(db: Db, batchId: string, paymentId: string): void {
  const b = openBatch(db, batchId);
  b.paymentIds = b.paymentIds.filter(x => x !== paymentId);
  const p = db.payments.find(x => x.id === paymentId);
  if (p?.batchId === batchId) p.batchId = undefined;
}

export interface BatchSummary {
  batch: CheckBatch;
  /** Payments in report order. */
  payments: Payment[];
  /** Ids listed in the batch whose ledger entries are missing (should never happen). */
  missingPaymentIds: string[];
  totalCents: Cents;
  checkCents: Cents;
  cashCents: Cents;
  checkCount: number;
  cashCount: number;
  /** Deposit amount minus batch total, once the treasurer has entered a deposit. */
  varianceCents?: Cents;
}

export function batchSummary(db: Db, batch: CheckBatch): BatchSummary {
  const byId = new Map(db.payments.map(p => [p.id, p]));
  const payments: Payment[] = [];
  const missingPaymentIds: string[] = [];
  for (const id of batch.paymentIds) {
    const p = byId.get(id);
    if (p && !p.voided) payments.push(p); else missingPaymentIds.push(id);
  }
  const checks = payments.filter(p => p.method === 'Check');
  const cash = payments.filter(p => p.method !== 'Check');
  const totalCents = sumCents(payments.map(p => p.amountCents));
  return {
    batch, payments, missingPaymentIds, totalCents,
    checkCents: sumCents(checks.map(p => p.amountCents)),
    cashCents: sumCents(cash.map(p => p.amountCents)),
    checkCount: checks.length, cashCount: cash.length,
    varianceCents: batch.depositAmountCents === undefined ? undefined : batch.depositAmountCents - totalCents,
  };
}

export interface ReconcileInput {
  depositDate: string;
  depositAmountCents: Cents;
  reconciledBy: string;
  notes?: string;
}

/**
 * Treasurer confirms the bank deposit for a batch. If the deposit differs from
 * the batch total an explanation is required, so a shortfall is never
 * silently accepted.
 */
export function reconcileBatch(db: Db, id: string, input: ReconcileInput, now = Date.now()): CheckBatch {
  const b = openBatch(db, id);
  if (!isISODate(input.depositDate)) throw new DomainError('bad-date', 'Enter the date of the bank deposit.');
  if (!Number.isSafeInteger(input.depositAmountCents) || input.depositAmountCents < 0) {
    throw new DomainError('bad-amount', 'Enter the amount of the bank deposit.');
  }
  if (!input.reconciledBy.trim()) throw new DomainError('name-required', 'Enter the name of the person reconciling the deposit.');
  const { totalCents, missingPaymentIds } = batchSummary(db, b);
  if (missingPaymentIds.length > 0) {
    throw new DomainError('batch-incomplete', 'This batch lists payments that are no longer on the ledger. Remove them from the batch first.');
  }
  if (input.depositAmountCents !== totalCents && !input.notes?.trim()) {
    throw new DomainError('variance-needs-note',
      'The deposit does not equal the batch total. Add a note explaining the difference before reconciling.');
  }
  b.status = 'reconciled';
  b.depositDate = input.depositDate;
  b.depositAmountCents = input.depositAmountCents;
  b.reconciledBy = input.reconciledBy.trim();
  b.reconciledAt = now;
  b.reconcileNotes = input.notes?.trim() || undefined;
  return b;
}

/** Undo a reconciliation so the batch can be corrected. */
export function reopenBatch(db: Db, id: string): CheckBatch {
  const b = db.batches.find(x => x.id === id);
  if (!b) throw new DomainError('not-found', 'That batch no longer exists.');
  b.status = 'open';
  b.reconciledAt = undefined;
  b.reconciledBy = undefined;
  return b;
}

/** Newest first. */
export function sortedBatches(db: Db): CheckBatch[] {
  return [...db.batches].sort((a, b) => b.preparedAt - a.preparedAt || b.id.localeCompare(a.id));
}
