import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Landmark } from 'lucide-react';
import { DomainError } from '../../domain/errors';
import { centsToDecimal, formatCents, parseMoney } from '../../domain/money';
import { formatDate, isISODate, localISODate } from '../../domain/text';
import type { Cents, CheckBatch } from '../../domain/types';
import { reconcileBatch } from '../../store/batches';
import { tryMutate } from '../../store/hooks';
import { MoneyField, Notice, TextAreaField, TextField, useToast } from '../../ui';
import { varianceWords, wasReopened } from './format';

interface Props {
  batch: CheckBatch;
  /** Total of the payments in the batch, from the ledger. */
  totalCents: Cents;
  /** Called after the deposit has really been stored. */
  onReconciled: () => void;
}

type Field = 'depositDate' | 'amount' | 'reconciledBy' | 'notes';

/**
 * The treasurer's step: compare the bank's deposit receipt with the batch.
 * The amount is never filled in from the batch total, because typing it from
 * the receipt is the check. A difference is accepted only with an explanation.
 */
export default function ReconcileForm({ batch, totalCents, onReconciled }: Props) {
  const toast = useToast();
  const form = useRef<HTMLFormElement>(null);
  // A batch that was reopened keeps the deposit details entered before, so they can be corrected.
  const reopened = wasReopened(batch);
  const [depositDate, setDepositDate] = useState(batch.depositDate ?? localISODate());
  const [amount, setAmount] = useState(batch.depositAmountCents === undefined ? '' : centsToDecimal(batch.depositAmountCents));
  const [reconciledBy, setReconciledBy] = useState('');
  const [notes, setNotes] = useState(batch.reconcileNotes ?? '');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [focusInvalid, setFocusInvalid] = useState(0);

  useEffect(() => {
    if (focusInvalid > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusInvalid]);

  const typed = amount.trim();
  const depositCents = typed === '' ? null : parseMoney(typed);
  const variance = depositCents === null ? null : depositCents - totalCents;
  const differs = variance !== null && variance !== 0;
  const clear = (field: Field) => { if (errors[field]) setErrors(e => ({ ...e, [field]: undefined })); };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problems: Partial<Record<Field, string>> = {};
    if (!isISODate(depositDate)) problems.depositDate = 'Enter the date of the bank deposit.';
    if (typed === '') problems.amount = 'Enter the amount of the bank deposit.';
    else if (depositCents === null) problems.amount = 'This is not an amount of money. Enter it like 255.00.';
    if (!reconciledBy.trim()) problems.reconciledBy = 'Enter the name of the person reconciling the deposit.';
    if (differs && !notes.trim()) {
      problems.notes = 'The deposit does not equal the batch total. Add a note explaining the difference before reconciling.';
    }
    if (depositCents === null || Object.keys(problems).length > 0) {
      setErrors(problems);
      setFormError(null);
      setFocusInvalid(n => n + 1);
      return;
    }
    const out = tryMutate(d => reconcileBatch(d, batch.id, { depositDate, depositAmountCents: depositCents, reconciledBy, notes }));
    if (!out.ok) {
      // Nothing was stored. The store's own reason goes next to the field it is about.
      const code = out.cause instanceof DomainError ? out.cause.code : '';
      const field: Field | undefined = ({
        'variance-needs-note': 'notes', 'bad-date': 'depositDate', 'bad-amount': 'amount', 'name-required': 'reconciledBy',
      } as Record<string, Field>)[code];
      if (field) { setErrors({ [field]: out.error }); setFormError(null); setFocusInvalid(n => n + 1); return; }
      setErrors({});
      setFormError(out.error);
      return;
    }
    const result = out.value.depositAmountCents === undefined ? 0 : out.value.depositAmountCents - totalCents;
    toast.success(`Deposit recorded. “${batch.label}” is reconciled: ${varianceWords(result).toLowerCase()}.`);
    onReconciled();
  };

  return (
    <form ref={form} className="card print:hidden space-y-5" onSubmit={submit} noValidate aria-labelledby="reconcile-heading">
      <div>
        <h2 id="reconcile-heading" className="text-lg font-semibold text-gray-900 flex items-center gap-2">
          <Landmark className="w-5 h-5 text-gray-700" aria-hidden="true" />
          Treasurer: record the bank deposit
        </h2>
        <p className="text-base text-gray-800 mt-1">
          After the deposit has been made, copy the date and the amount from the bank's receipt.
          The batch total is {formatCents(totalCents)}.
        </p>
      </div>

      {reopened && batch.depositAmountCents !== undefined && (
        <Notice tone="info" title="This batch was reconciled before and then reopened">
          The deposit recorded then
          was {formatCents(batch.depositAmountCents)}{batch.depositDate ? ` on ${formatDate(batch.depositDate)}` : ''}
          {' '}({varianceWords(batch.depositAmountCents - totalCents).toLowerCase()} as the batch stands now).
          Those details are filled in below so they can be corrected. Nothing counts as reconciled until the
          deposit is recorded again.
        </Notice>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <TextField
          label="Deposit date"
          type="date"
          help={depositDate > localISODate()
            ? 'This date is in the future. Check it against the bank\'s receipt.'
            : 'The date on the bank\'s receipt.'}
          value={depositDate}
          onChange={e => { setDepositDate(e.target.value); clear('depositDate'); }}
          error={errors.depositDate}
        />
        <MoneyField
          label="Amount on the bank deposit slip"
          help={reopened
            ? 'Filled in from the deposit recorded before. Check it against the receipt.'
            : 'Type it from the receipt; it is not filled in for you.'}
          value={amount}
          onChange={e => { setAmount(e.target.value); clear('amount'); }}
          error={errors.amount}
        />
        <TextField
          label="Reconciled by"
          autoComplete="name"
          help="Your name."
          value={reconciledBy}
          onChange={e => { setReconciledBy(e.target.value); clear('reconciledBy'); }}
          error={errors.reconciledBy}
        />
      </div>

      <p
        aria-live="polite"
        aria-atomic="true"
        className={`flex items-start gap-2 text-base font-semibold rounded-lg border px-3 py-2 ${
          variance === null ? 'border-gray-400 bg-gray-50 text-gray-900'
            : variance === 0 ? 'border-green-600 bg-green-50 text-green-950'
              : 'border-amber-500 bg-amber-50 text-amber-950'}`}
      >
        {variance === 0 && <CheckCircle2 className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />}
        {differs && <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />}
        <span>
          {variance === null && (typed === ''
            ? 'Enter the deposit amount to compare it with the batch total.'
            : 'The deposit amount is not an amount of money yet.')}
          {variance === 0 && `Matches the batch total of ${formatCents(totalCents)}.`}
          {variance !== null && variance < 0 && `${varianceWords(variance)}: the deposit is less than the batch total of ${formatCents(totalCents)}.`}
          {variance !== null && variance > 0 && `${varianceWords(variance)}: the deposit is more than the batch total of ${formatCents(totalCents)}.`}
        </span>
      </p>

      <TextAreaField
        label="Notes"
        optional={!differs}
        rows={2}
        help={differs
          ? 'The deposit does not equal the batch total, so explain the difference here (for example “one $5 bill short; recounted”).'
          : 'Needed only when the deposit does not equal the batch total.'}
        value={notes}
        onChange={e => { setNotes(e.target.value); clear('notes'); }}
        error={errors.notes}
      />

      {formError && (
        <Notice tone="danger" title="The deposit was not recorded">
          {formError} What you entered is still here.
        </Notice>
      )}

      <div className="flex flex-wrap justify-end gap-3 border-t border-gray-300 pt-4">
        <button type="submit" className="btn-primary">
          <CheckCircle2 className="w-5 h-5" aria-hidden="true" />Record deposit and reconcile
        </button>
      </div>
    </form>
  );
}
