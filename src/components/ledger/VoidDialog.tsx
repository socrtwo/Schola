import { useId, useState } from 'react';
import { formatCents } from '../../domain/money';
import type { Db, Payment } from '../../domain/types';
import { voidPayment } from '../../store/payments';
import { Modal, TextField, useSave } from '../../ui';
import { useFocusFirstInvalid } from '../people/shared';
import { batchOf, payerLabel, paymentLine } from './paymentText';

interface Props {
  db: Db;
  payment: Payment;
  onClose: () => void;
  onVoided: () => void;
}

/** Ask why, then void a ledger entry. The entry is kept, crossed out, and counts as $0. */
export function VoidDialog({ db, payment, onClose, onVoided }: Props) {
  const formId = useId();
  const save = useSave();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid();
  const batch = batchOf(db, payment);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError('Say why this entry is being voided, for example “entered twice” or “check returned by the bank”.');
      focusFirstInvalid();
      return;
    }
    const out = save(
      d => voidPayment(d, payment.id, reason),
      `Voided the ${formatCents(payment.amountCents)} entry for ${payerLabel(db, payment)}. It now counts as $0.00.`,
    );
    if (out.ok) onVoided();
  };

  return (
    <Modal
      title="Void this ledger entry?"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Keep the entry</button>
          <button type="submit" form={formId} className="btn-danger">Void entry</button>
        </>
      }
    >
      <form id={formId} ref={formRef} onSubmit={onSubmit} noValidate className="space-y-4 text-base text-gray-900">
        <p className="font-semibold">{paymentLine(db, payment)}</p>
        <p>
          Voiding does not erase anything. The entry stays on the ledger, crossed out, with your reason,
          and counts as $0.00 in every total. You can restore it later.
        </p>
        {batch && (
          <p>This entry is in the deposit “{batch.label}”. Voiding takes it out of that deposit.</p>
        )}
        <TextField
          label="Reason for voiding" value={reason} error={error} autoComplete="off" data-autofocus
          onChange={e => { setReason(e.target.value); setError(null); }}
          help="Kept with the entry so anyone reading the ledger later knows why."
        />
      </form>
    </Modal>
  );
}
