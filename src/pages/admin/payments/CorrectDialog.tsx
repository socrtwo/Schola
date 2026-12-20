/**
 * Correct a payment recorded by mistake. The original is never changed: an
 * equal and opposite entry cancels it out, then the right payment can be
 * recorded afresh.
 */
import { useState, type FormEvent } from 'react';
import type { DepositBatch, Payment, Person } from '../../../core/model';
import { formatCents } from '../../../core/money';
import { useAction, useAuth, useStore } from '../../../core/react';
import { formatDate, localISODate } from '../../../core/text';
import { Modal, Notice, TextAreaField } from '../../../ui';
import { personName } from '../people/shared';
import { KIND_LABELS, batchClosed, tenderLabel } from './paymentText';
import { reversePayment } from './recordPayment';

interface Props {
  payment: Payment;
  person: Person | undefined;
  batch: DepositBatch | undefined;
  onClose: () => void;
  /** After the offsetting entry is saved; `recordCorrect` = staff want to record the right payment now. */
  onDone: (reversal: Payment, recordCorrect: boolean) => void;
}

export function CorrectDialog({ payment, person, batch, onClose, onDone }: Props) {
  const store = useStore();
  const { user } = useAuth();
  const run = useAction();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (recordCorrect: boolean, ev?: FormEvent) => {
    ev?.preventDefault();
    if (saving) return;
    if (!reason.trim()) { setError('Say what was wrong, for example “typed $85 instead of $58”.'); return; }
    setSaving(true);
    setFailure(null);
    const out = await run(() => reversePayment(store, user, payment.id, reason, localISODate()));
    setSaving(false);
    if (out.ok && out.value) onDone(out.value, recordCorrect);
    else setFailure(out.error ?? 'Nothing was saved.');
  };

  return (
    <Modal
      title="Correct a payment"
      onClose={onClose}
      dismissible={!saving}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="btn-secondary" onClick={() => { void save(false); }} disabled={saving}>Cancel it out only</button>
          <button type="submit" form="correct-form" className="btn-primary" disabled={saving}>Cancel it out and record the right payment</button>
        </>
      }
    >
      <form id="correct-form" onSubmit={ev => { void save(true, ev); }} noValidate className="space-y-4">
        {failure && <Notice tone="danger" title="Not saved">{failure}</Notice>}
        <p className="text-base text-gray-900">
          <strong>{formatCents(payment.amountCents)}</strong> {KIND_LABELS[payment.kind].toLowerCase()}, {tenderLabel(payment)}, received{' '}
          {formatDate(payment.receivedOn)}{person ? ` from ${personName(person)}` : ''}.
        </p>
        <Notice tone="info" title="How corrections work">
          Money records are never changed or deleted. Schola adds an entry of {formatCents(-payment.amountCents)} that cancels this one
          out, so the history shows both. Then you can record the right payment.
          {batch && !batchClosed(batch) && ` This payment is waiting in the deposit batch “${batch.label}”; it will be taken out of that batch.`}
          {batch && batchClosed(batch) && ` This payment was already deposited (batch “${batch.label}”). The correcting entry is not part of any deposit; settle the difference with the bank as usual.`}
        </Notice>
        <TextAreaField
          label="What was wrong"
          rows={2}
          value={reason}
          onChange={e => { setReason(e.target.value); setError(null); }}
          error={error}
        />
      </form>
    </Modal>
  );
}
