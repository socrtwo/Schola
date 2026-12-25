/**
 * Recording money. Payments are never edited or deleted: a mistake is put
 * right by an offsetting entry (reversePayment) that points at the original,
 * and then, if needed, a new correct payment.
 */
import type { SignedInUser } from '../../../core/auth';
import { recordAudit } from '../../../core/audit';
import { DomainError, NotFoundError } from '../../../core/errors';
import { MOVED_WITHIN_BOOKS } from '../../../core/finance';
import { registrationAccount } from '../../../core/ledger';
import { runAllOrNothing } from '../../../core/merge';
import type { Cents, ID, ISODate, NewRecord, Payment, PaymentKind, PaymentMethod } from '../../../core/model';
import { formatCents } from '../../../core/money';
import { personName } from '../../../core/people';
import type { DataStore } from '../../../core/store';
import { isISODate } from '../../../core/text';
import { KIND_LABELS, METHOD_LABELS } from './paymentText';

export interface PaymentInput {
  /** 'refund' records money paid back (stored as a negative amount of kind 'refund'). */
  mode: 'payment' | 'refund';
  personId: ID;
  registrationId: ID | null;
  /** For payments; refunds are always kind 'refund'. */
  kind: PaymentKind;
  method: PaymentMethod;
  /** Positive, as typed. */
  amountCents: Cents;
  receivedOn: ISODate;
  checkNumber?: string;
  reference?: string;
  notes?: string;
  /** The fund it belongs to; left out = decided by the money rules. */
  fund?: string;
}

/** Kinds that must be tied to a registration. */
export const NEEDS_REGISTRATION: readonly PaymentKind[] = ['registration', 'late-fee'];

export async function recordPayment(store: DataStore, user: SignedInUser | null, input: PaymentInput): Promise<Payment> {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    throw new DomainError('bad-amount', 'Enter an amount greater than zero.');
  }
  if (!isISODate(input.receivedOn)) throw new DomainError('bad-date', 'Enter the date the money was received.');
  const person = await store.collection('people').get(input.personId);
  if (!person) throw new NotFoundError('people', input.personId);
  if (person.mergedIntoId) throw new DomainError('merged', 'That record was merged into another. Choose the person again.');
  const kind: PaymentKind = input.mode === 'refund' ? 'refund' : input.kind;
  if ((input.mode === 'refund' || NEEDS_REGISTRATION.includes(kind)) && !input.registrationId) {
    throw new DomainError('needs-registration', 'Choose the registration this is for.');
  }
  const reg = input.registrationId ? await store.collection('registrations').get(input.registrationId) : null;
  if (input.registrationId && !reg) throw new NotFoundError('registrations', input.registrationId);
  if (input.mode === 'refund' && reg) {
    const paid = registrationAccount(reg, await store.collection('payments').list({ where: { registrationId: reg.id } })).netPaidCents;
    if (input.amountCents > paid) {
      throw new DomainError('refund-too-large',
        paid > 0
          ? `This registration has ${formatCents(paid)} paid, so at most ${formatCents(paid)} can be refunded.`
          : 'Nothing has been paid on this registration, so there is nothing to refund.');
    }
  }
  const record: NewRecord<Payment> = {
    personId: person.id,
    registrationId: reg?.id ?? null,
    offeringId: null,
    termId: reg?.termId ?? null,
    kind,
    method: input.method,
    amountCents: input.mode === 'refund' ? -input.amountCents : input.amountCents,
    receivedOn: input.receivedOn,
    batchId: null,
    recordedByUserId: user?.userId ?? null,
  };
  if (input.method === 'check' && input.checkNumber?.trim()) record.checkNumber = input.checkNumber.trim();
  if (input.reference?.trim()) record.reference = input.reference.trim();
  if (input.notes?.trim()) record.notes = input.notes.trim();
  if (input.fund) record.fund = input.fund;
  const saved = await store.collection('payments').insert(record);
  const how = saved.method === 'check' && saved.checkNumber ? `check ${saved.checkNumber}` : METHOD_LABELS[saved.method].toLowerCase();
  await recordAudit(store, user, {
    action: 'create', collection: 'payments', recordId: saved.id,
    summary: input.mode === 'refund'
      ? `Recorded a refund of ${formatCents(-saved.amountCents)} by ${how} to ${personName(person)}.`
      : `Recorded ${formatCents(saved.amountCents)} by ${how} from ${personName(person)} (${KIND_LABELS[kind].toLowerCase()}).`,
  });
  return saved;
}

/**
 * Cancel out a payment recorded by mistake with an equal and opposite entry.
 * The original stays as it was. If it was waiting in an open deposit batch it
 * is taken out of that batch (nothing to deposit). All or nothing; audited.
 */
export async function reversePayment(
  store: DataStore, user: SignedInUser | null, originalId: ID, reason: string, today: ISODate,
): Promise<Payment> {
  if (!reason.trim()) throw new DomainError('reason-required', 'Say why this payment is being corrected.');
  const reversal = await runAllOrNothing(store, async ops => {
    const s = ops.store;
    const original = await s.collection('payments').get(originalId);
    if (!original) throw new NotFoundError('payments', originalId);
    if (original.reversesPaymentId) {
      throw new DomainError('is-correction', 'This entry is itself a correction. Record a new payment instead of correcting it.');
    }
    const existing = await s.collection('payments').list({ where: { reversesPaymentId: originalId } });
    if (existing.length > 0) throw new DomainError('already-corrected', 'This payment has already been corrected.');
    const batch = original.batchId ? await s.collection('batches').get(original.batchId) : null;
    if (batch && batch.depositedOn === null) {
      await ops.update('payments', original.id, { batchId: null }, original.version);
    }
    const entry: NewRecord<Payment> = {
      personId: original.personId,
      registrationId: original.registrationId,
      offeringId: original.offeringId,
      termId: original.termId,
      kind: original.kind,
      method: original.method,
      amountCents: -original.amountCents,
      receivedOn: today,
      batchId: null,
      recordedByUserId: user?.userId ?? null,
      reversesPaymentId: original.id,
      notes: `Correction of the ${formatCents(original.amountCents)} entry of ${original.receivedOn}: ${reason.trim()}`,
    };
    if (original.checkNumber) entry.checkNumber = original.checkNumber;
    if (original.reference) entry.reference = original.reference;
    if (original.fund) entry.fund = original.fund;
    const saved = await ops.insert('payments', entry);
    return { saved, original };
  });
  await recordAudit(store, user, {
    action: 'create', collection: 'payments', recordId: reversal.saved.id,
    summary: `Corrected payment ${reversal.original.id} (${formatCents(reversal.original.amountCents)} of ${reversal.original.receivedOn}) `
      + `with an offsetting entry of ${formatCents(reversal.saved.amountCents)}: ${reason.trim()}`,
  });
  return reversal.saved;
}

/**
 * What was paid beyond the charge stays with the school as a gift, when the
 * person agreed. No money moves: one entry takes it off the registration and
 * one books it as a donation. All or nothing; audited.
 */
export async function giveOverpayment(
  store: DataStore, user: SignedInUser | null, registrationId: ID, amountCents: Cents, today: ISODate,
): Promise<Payment> {
  const gift = await runAllOrNothing(store, async ops => {
    const reg = await ops.store.collection('registrations').get(registrationId);
    if (!reg) throw new NotFoundError('registrations', registrationId);
    const over = -registrationAccount(reg, await ops.store.collection('payments').list({ where: { registrationId } })).balanceCents;
    if (over <= 0 || amountCents !== over) {
      throw new DomainError('changed', 'What is paid on this registration has changed in the meantime. Look at the amounts again. Nothing was saved.');
    }
    const both = {
      personId: reg.personId, offeringId: null, termId: reg.termId, method: 'other' as const, receivedOn: today, batchId: null,
      recordedByUserId: user?.userId ?? null, reference: MOVED_WITHIN_BOOKS,
    };
    await ops.insert('payments', { ...both, registrationId, kind: 'registration', amountCents: -over, notes: 'Given as a donation.' });
    const donation = await ops.insert('payments', {
      ...both, registrationId: null, kind: 'donation', amountCents: over, notes: `Paid more than charged on registration ${reg.confirmationCode}.`,
    });
    return { donation, code: reg.confirmationCode };
  });
  await recordAudit(store, user, {
    action: 'create', collection: 'payments', recordId: gift.donation.id,
    summary: `Booked ${formatCents(amountCents)} paid too much on registration ${gift.code} as a donation.`,
  });
  return gift.donation;
}
