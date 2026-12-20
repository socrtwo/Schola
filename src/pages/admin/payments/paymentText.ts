/** Plain-language labels for payments, shared by the money screens. */
import type { DepositBatch, ExpenseKind, Payment, PaymentKind, PaymentMethod } from '../../../core/model';

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  check: 'Check', cash: 'Cash', card: 'Card', paypal: 'PayPal', stripe: 'Stripe (online card)', bank: 'Bank transfer', other: 'Other',
};

export const KIND_LABELS: Record<PaymentKind, string> = {
  registration: 'Registration fee', door: 'Door admission', donation: 'Donation', membership: 'Membership dues',
  materials: 'Materials', 'late-fee': 'Late fee', refund: 'Refund', other: 'Other',
};

export const EXPENSE_KIND_LABELS: Record<ExpenseKind, string> = {
  'presenter-fee': 'Presenter fee', venue: 'Room or venue', materials: 'Materials', printing: 'Printing',
  postage: 'Postage', advertising: 'Advertising', other: 'Other',
};

/** "Check 1042", "Check (no number)", "Cash", "Card, ref 88A1". */
export function tenderLabel(p: Pick<Payment, 'method' | 'checkNumber' | 'reference'>): string {
  if (p.method === 'check') return p.checkNumber ? `Check ${p.checkNumber}` : 'Check (no number)';
  const base = METHOD_LABELS[p.method] ?? p.method;
  return p.reference ? `${base}, ref ${p.reference}` : base;
}

export const batchClosed = (b: Pick<DepositBatch, 'depositedOn'>): boolean => b.depositedOn !== null;

/** A short receipt number people can read out: the first 8 characters of the id. */
export function receiptNumber(p: Pick<Payment, 'id'>): string {
  return p.id.replace(/-/g, '').slice(0, 8).toUpperCase();
}
