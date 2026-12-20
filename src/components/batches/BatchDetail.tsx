import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Download, Lock, Printer, Trash2, Undo2 } from 'lucide-react';
import { formatCents } from '../../domain/money';
import { formatDate } from '../../domain/text';
import type { CheckBatch, Db, Payment } from '../../domain/types';
import { downloadCSV } from '../../io/csv';
import { batchCsv } from '../../io/exports';
import { batchSummary, deleteBatch, removeFromBatch, reopenBatch } from '../../store/batches';
import { ConfirmDialog, Notice, useSave, useToast } from '../../ui';
import { fileSlug } from '../rosters/people';
import { StatusBadge } from './BatchList';
import DepositReport from './DepositReport';
import { countOf, dateTime, payerInfo, tenderWords, varianceWords } from './format';
import ReconcileForm from './ReconcileForm';

interface Props {
  db: Db;
  batch: CheckBatch;
  onBack: () => void;
}

type Asking =
  | { kind: 'delete' }
  | { kind: 'reopen' }
  | { kind: 'remove'; payment: Payment };

/** One deposit batch: its printable report, and what can still be done with it. */
export default function BatchDetail({ db, batch, onBack }: Props) {
  const save = useSave();
  const toast = useToast();
  const heading = useRef<HTMLHeadingElement>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [focusHeading, setFocusHeading] = useState(0);
  const summary = batchSummary(db, batch);
  const open = batch.status === 'open';
  const missing = summary.missingPaymentIds.length;
  const variance = summary.varianceCents;

  // Opening a batch replaces the list, so tell keyboard and screen-reader users where they are.
  // The same happens after a change that removes the control that had focus.
  useEffect(() => { heading.current?.focus(); }, [batch.id, focusHeading]);

  const exportCsv = () => {
    const file = `${fileSlug(batch.label, 'deposit-batch')}.csv`;
    if (downloadCSV(file, batchCsv(db, batch))) toast.success(`Deposit report exported to ${file}. Look in your Downloads folder.`);
    else toast.error('The file could not be created on this device.');
  };

  const confirmed = () => {
    const what = asking;
    setAsking(null);
    if (!what) return;
    if (what.kind === 'delete') {
      const count = summary.payments.length;
      const out = save(d => deleteBatch(d, batch.id),
        `Batch “${batch.label}” was deleted. ${countOf(count, 'payment is', 'payments are')} back on the waiting list; nothing was removed from the ledger.`);
      if (out.ok) onBack();
    } else if (what.kind === 'reopen') {
      save(d => reopenBatch(d, batch.id), `“${batch.label}” is open again. Correct it, then record the bank deposit again.`);
      setFocusHeading(n => n + 1);
    } else {
      const who = payerInfo(db, what.payment);
      save(d => removeFromBatch(d, batch.id, what.payment.id),
        `The payment from ${who.name} (${formatCents(what.payment.amountCents)}) was taken out of this batch and is back on the waiting list.`);
      setFocusHeading(n => n + 1);
    }
  };

  const removeMissing = () => {
    const ids = summary.missingPaymentIds;
    save(d => { for (const id of ids) removeFromBatch(d, batch.id, id); },
      `${countOf(ids.length, 'line that was', 'lines that were')} no longer on the ledger ${ids.length === 1 ? 'was' : 'were'} removed from this batch.`);
    setFocusHeading(n => n + 1);
  };

  return (
    <div className="space-y-6">
      <div className="print:hidden space-y-4">
        <button type="button" className="btn-secondary" onClick={onBack}>
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />Back to all deposits
        </button>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h2 ref={heading} tabIndex={-1} className="text-xl font-bold text-gray-900 break-words outline-none">{batch.label}</h2>
            <p className="text-base text-gray-800 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <StatusBadge batch={batch} />
              <span>
                Prepared by {batch.preparedBy || 'someone whose name was not recorded'} on {dateTime(batch.preparedAt)} ·{' '}
                {countOf(summary.payments.length, 'payment', 'payments')} · {formatCents(summary.totalCents)}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button type="button" className="btn-primary" onClick={() => window.print()}>
              <Printer className="w-5 h-5" aria-hidden="true" />Print deposit report
            </button>
            <button type="button" className="btn-secondary" onClick={exportCsv}>
              <Download className="w-5 h-5" aria-hidden="true" />Export CSV
            </button>
            {open && (
              <button type="button" className="btn-danger" onClick={() => setAsking({ kind: 'delete' })}>
                <Trash2 className="w-5 h-5" aria-hidden="true" />Delete batch
              </button>
            )}
          </div>
        </div>

        {missing > 0 && (
          <Notice
            tone="warning"
            title={`${countOf(missing, 'line in this batch refers', 'lines in this batch refer')} to ${missing === 1 ? 'an entry that is' : 'entries that are'} no longer on the ledger`}
            action={open ? (
              <button type="button" className="btn-secondary" onClick={removeMissing}>
                Remove {countOf(missing, 'missing line', 'missing lines')} from this batch
              </button>
            ) : undefined}
          >
            {missing === 1 ? 'It is' : 'They are'} not counted in the totals below, and the batch cannot be reconciled
            until {missing === 1 ? 'it has' : 'they have'} been removed.
            {!open && ' Reopen the batch first, then remove them.'}
          </Notice>
        )}

        {open && summary.payments.length === 0 && missing === 0 && (
          <Notice tone="info" title="This batch has no payments in it">
            There is nothing to deposit, so there is nothing to reconcile. Delete the batch, or go back and make a new one.
          </Notice>
        )}

        {!open && (
          <Notice
            tone={variance === 0 ? 'success' : 'warning'}
            title={variance === undefined
              ? 'Reconciled'
              : variance === 0
                ? 'Reconciled: the bank deposit matches the batch total'
                : `Reconciled with a difference: the bank deposit is ${varianceWords(variance).toLowerCase()}`}
            action={
              <button type="button" className="btn-secondary" onClick={() => setAsking({ kind: 'reopen' })}>
                <Undo2 className="w-5 h-5" aria-hidden="true" />Reopen to correct
              </button>
            }
          >
            <p>
              {batch.depositAmountCents !== undefined && `${formatCents(batch.depositAmountCents)} was deposited`}
              {batch.depositAmountCents !== undefined && batch.depositDate ? ` on ${formatDate(batch.depositDate)}` : ''}
              {batch.depositAmountCents !== undefined && `; the batch total is ${formatCents(summary.totalCents)}. `}
              Recorded by {batch.reconciledBy || 'someone whose name was not recorded'}
              {batch.reconciledAt !== undefined && ` on ${dateTime(batch.reconciledAt)}`}.
            </p>
            {batch.reconcileNotes && (
              <p className="mt-1 whitespace-pre-wrap break-words"><span className="font-semibold">Treasurer's note: </span>{batch.reconcileNotes}</p>
            )}
            <p className="mt-1 flex items-start gap-2">
              <Lock className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                This batch is locked: its payments cannot be removed, changed or voided, and the batch cannot
                be deleted, unless it is reopened.
              </span>
            </p>
          </Notice>
        )}
      </div>

      <DepositReport db={db} summary={summary} onRemove={open ? payment => setAsking({ kind: 'remove', payment }) : undefined} />

      {open && summary.payments.length > 0 && (
        <ReconcileForm batch={batch} totalCents={summary.totalCents} onReconciled={() => setFocusHeading(n => n + 1)} />
      )}

      {asking?.kind === 'delete' && (
        <ConfirmDialog title={`Delete “${batch.label}”?`} confirmLabel="Delete batch" destructive onConfirm={confirmed} onCancel={() => setAsking(null)}>
          <p>
            The batch itself is removed. Its {countOf(summary.payments.length, 'payment goes', 'payments go')} back
            to the list of checks and cash waiting to be deposited.
          </p>
          <p>Nothing is removed from the ledger, and no amount changes.</p>
        </ConfirmDialog>
      )}
      {asking?.kind === 'reopen' && (
        <ConfirmDialog title={`Reopen “${batch.label}”?`} confirmLabel="Reopen batch" onConfirm={confirmed} onCancel={() => setAsking(null)}>
          <p>The batch will no longer count as reconciled, and its payments can be changed again.</p>
          <p>
            The deposit date, amount and note entered before are kept so they can be corrected.
            The deposit has to be recorded again to lock the batch.
          </p>
        </ConfirmDialog>
      )}
      {asking?.kind === 'remove' && (
        <ConfirmDialog title="Take this payment out of the batch?" confirmLabel="Remove from batch" onConfirm={confirmed} onCancel={() => setAsking(null)}>
          <p>
            {payerInfo(db, asking.payment).name}, {tenderWords(asking.payment)}, {formatCents(asking.payment.amountCents)}, goes
            back to the list of checks and cash waiting to be deposited. Nothing is removed from the ledger.
          </p>
          <p>A payment cannot be added to a batch that already exists: to put it back you would delete this batch and make it again.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
