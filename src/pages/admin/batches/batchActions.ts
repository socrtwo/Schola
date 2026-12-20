/**
 * Deposit batches: create, add and remove checks and cash, and close (count,
 * compare with the expected total, lock). Every change is audited. A closed
 * batch (depositedOn set) is locked: nothing is added or removed.
 */
import type { SignedInUser } from '../../../core/auth';
import { recordAudit } from '../../../core/audit';
import { DomainError, NotFoundError } from '../../../core/errors';
import { batchTotals, isDepositable, reversedPaymentIds } from '../../../core/ledger';
import { runAllOrNothing } from '../../../core/merge';
import type { Cents, DepositBatch, ID, ISODate, Payment } from '../../../core/model';
import { formatCents } from '../../../core/money';
import type { DataStore } from '../../../core/store';
import { isISODate } from '../../../core/text';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function openBatch(store: DataStore, id: ID): Promise<DepositBatch> {
  const b = await store.collection('batches').get(id);
  if (!b) throw new NotFoundError('batches', id);
  if (b.depositedOn !== null) throw new DomainError('batch-closed', `“${b.label}” is closed. Nothing can be added or removed.`);
  return b;
}

export async function createBatch(
  store: DataStore, user: SignedInUser | null, input: { label: string; preparedByName: string; notes?: string },
): Promise<DepositBatch> {
  if (!input.label.trim()) throw new DomainError('label-required', 'Give the batch a name.');
  if (!input.preparedByName.trim()) throw new DomainError('name-required', 'Enter the name of the person preparing the deposit.');
  const b = await store.collection('batches').insert({
    label: input.label.trim(),
    preparedByName: input.preparedByName.trim(),
    preparedAt: new Date().toISOString(),
    depositedOn: null,
    countedCents: null,
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
  });
  await recordAudit(store, user, { action: 'create', collection: 'batches', recordId: b.id, summary: `Started deposit batch “${b.label}”.` });
  return b;
}

/** Put undeposited checks and cash into an open batch. All or nothing. */
export async function addToBatch(
  store: DataStore, user: SignedInUser | null, batchId: ID, payments: readonly Pick<Payment, 'id' | 'version'>[],
): Promise<number> {
  if (payments.length === 0) throw new DomainError('nothing-chosen', 'Choose at least one payment to add.');
  const { batch, total } = await runAllOrNothing(store, async ops => {
    const s = ops.store;
    const b = await openBatch(s, batchId);
    const all = await s.collection('payments').list();
    const reversed = reversedPaymentIds(all);
    const byId = new Map(all.map(p => [p.id, p]));
    let sum = 0;
    for (const want of payments) {
      const p = byId.get(want.id);
      if (!p) throw new NotFoundError('payments', want.id);
      if (p.batchId) throw new DomainError('already-batched', 'One of these payments has just been put in a batch by someone else. Reload and choose again.');
      if (!isDepositable(p, reversed)) throw new DomainError('not-depositable', 'Only checks and cash received can go into a deposit.');
      await ops.update('payments', p.id, { batchId }, want.version);
      sum += p.amountCents;
    }
    return { batch: b, total: sum };
  });
  await recordAudit(store, user, {
    action: 'update', collection: 'batches', recordId: batchId,
    summary: `Added ${plural(payments.length, 'payment')} (${formatCents(total)}) to deposit batch “${batch.label}”.`,
  });
  return payments.length;
}

export async function removeFromBatch(
  store: DataStore, user: SignedInUser | null, batchId: ID, payment: Pick<Payment, 'id' | 'version'>,
): Promise<void> {
  const b = await openBatch(store, batchId);
  const p = await store.collection('payments').get(payment.id);
  if (!p) throw new NotFoundError('payments', payment.id);
  if (p.batchId !== batchId) throw new DomainError('not-in-batch', 'That payment is no longer in this batch. Reload the page.');
  await store.collection('payments').update(p.id, { batchId: null }, { expectedVersion: payment.version });
  await recordAudit(store, user, {
    action: 'update', collection: 'batches', recordId: batchId,
    summary: `Took a payment of ${formatCents(p.amountCents)} (received ${p.receivedOn}) out of deposit batch “${b.label}”.`,
  });
}

export interface CloseInput {
  /** What was counted (or is on the bank's deposit slip). */
  countedCents: Cents;
  depositedOn: ISODate;
  /** Needed when the count differs from the expected total. */
  note?: string;
  /** The expected total the person saw; if the batch changed since, closing is refused. */
  expectedCents: Cents;
  /** The batch version the person saw. */
  version: number;
}

/** Count, compare and lock the batch. */
export async function closeBatch(store: DataStore, user: SignedInUser | null, batchId: ID, input: CloseInput): Promise<DepositBatch> {
  if (!Number.isSafeInteger(input.countedCents) || input.countedCents < 0) throw new DomainError('bad-amount', 'Enter the amount counted.');
  if (!isISODate(input.depositedOn)) throw new DomainError('bad-date', 'Enter the deposit date.');
  const b = await openBatch(store, batchId);
  const inBatch = await store.collection('payments').list({ where: { batchId } });
  if (inBatch.length === 0) throw new DomainError('empty', 'There is nothing in this batch to deposit.');
  const expected = batchTotals(inBatch).expectedCents;
  if (expected !== input.expectedCents) {
    throw new DomainError('batch-changed', `The batch changed while you were counting: it now comes to ${formatCents(expected)}. Check the list and count again.`);
  }
  const diff = input.countedCents - expected;
  const note = input.note?.trim() ?? '';
  if (diff !== 0 && !note) {
    throw new DomainError('note-required', 'The count does not match the expected total. Explain the difference in the note before closing.');
  }
  const notes = [b.notes?.trim(), note ? `When closed: ${note}` : ''].filter(Boolean).join('\n\n');
  const closed = await store.collection('batches').update(batchId, {
    depositedOn: input.depositedOn, countedCents: input.countedCents, ...(notes ? { notes } : {}),
  }, { expectedVersion: input.version });
  await recordAudit(store, user, {
    action: 'update', collection: 'batches', recordId: batchId,
    summary: `Closed deposit batch “${b.label}” for deposit on ${input.depositedOn}: expected ${formatCents(expected)}, `
      + `counted ${formatCents(input.countedCents)}${diff === 0 ? ' (matches)' : diff < 0 ? ` (short by ${formatCents(-diff)})` : ` (over by ${formatCents(diff)})`}.`,
  });
  return closed;
}

/** "Matches", "Short by $5.00", "Over by $1.00". */
export function differenceWords(diffCents: Cents): string {
  if (diffCents === 0) return 'Matches the expected total';
  return diffCents < 0 ? `Short by ${formatCents(-diffCents)}` : `Over by ${formatCents(diffCents)}`;
}
