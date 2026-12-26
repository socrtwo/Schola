/** Saving and removing expenses, with audit entries. */
import type { SignedInUser } from '../../../core/auth';
import { recordAudit } from '../../../core/audit';
import { DomainError, NotFoundError } from '../../../core/errors';
import { financeRules } from '../../../core/finance';
import { SETTINGS_ID, type Expense, type NewRecord, type RecordPatch } from '../../../core/model';
import { formatCents } from '../../../core/money';
import type { DataStore } from '../../../core/store';
import { EXPENSE_KIND_LABELS } from '../payments/paymentText';

export type ExpenseInput = Omit<NewRecord<Expense>, 'id'>;

function describe(e: Pick<Expense, 'amountCents' | 'kind' | 'payee' | 'paidOn'>): string {
  return `${formatCents(e.amountCents)} ${EXPENSE_KIND_LABELS[e.kind].toLowerCase()} to ${e.payee}${e.paidOn ? `, paid ${e.paidOn}` : ', not paid yet'}`;
}

async function check(store: DataStore, input: ExpenseInput, before?: Expense): Promise<void> {
  if (!input.payee.trim()) throw new DomainError('payee-required', 'Enter who is being paid.');
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new DomainError('bad-amount', 'Enter an amount greater than zero.');
  if (input.paidOn && !before?.paidOn && !input.voucherDate && financeRules(await store.collection('settings').get(SETTINGS_ID)).requireVoucher) {
    throw new DomainError('voucher-required', 'Enter the date of the invoice or voucher before marking this as paid.');
  }
}

export async function createExpense(store: DataStore, user: SignedInUser | null, input: ExpenseInput): Promise<Expense> {
  await check(store, input);
  const saved = await store.collection('expenses').insert(input);
  await recordAudit(store, user, { action: 'create', collection: 'expenses', recordId: saved.id, summary: `Recorded an expense: ${describe(saved)}.` });
  return saved;
}

/** Change an expense the person edited; `version` is the one they saw. */
export async function updateExpense(
  store: DataStore, user: SignedInUser | null, before: Expense, input: ExpenseInput,
): Promise<Expense> {
  await check(store, input, before);
  const patch: RecordPatch<Expense> = { ...input };
  const saved = await store.collection('expenses').update(before.id, patch, { expectedVersion: before.version });
  await recordAudit(store, user, {
    action: 'update', collection: 'expenses', recordId: saved.id,
    summary: `Changed an expense from ${describe(before)} to ${describe(saved)}.`,
  });
  return saved;
}

/** Only an expense not yet paid can be removed; a paid one is changed instead. */
export async function deleteExpense(store: DataStore, user: SignedInUser | null, e: Expense): Promise<void> {
  const cur = await store.collection('expenses').get(e.id);
  if (!cur) throw new NotFoundError('expenses', e.id);
  if (cur.paidOn) throw new DomainError('paid', 'This expense has been paid, so it cannot be removed. Change it instead.');
  await store.collection('expenses').remove(e.id, { expectedVersion: e.version });
  await recordAudit(store, user, { action: 'delete', collection: 'expenses', recordId: e.id, summary: `Removed an unpaid expense: ${describe(cur)}.` });
}
