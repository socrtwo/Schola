import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, FilePlus2, Inbox } from 'lucide-react';
import { DomainError } from '../../domain/errors';
import { formatCents, sumCents } from '../../domain/money';
import { formatDate } from '../../domain/text';
import type { CheckBatch, Db, Payment } from '../../domain/types';
import { batchablePayments, createBatch } from '../../store/batches';
import { tryMutate } from '../../store/hooks';
import { EmptyState, Notice, TextAreaField, TextField, useToast } from '../../ui';
import { checkKey, countOf, payerInfo, purposeOf, tenderLabel, tenderWords } from './format';

interface Props {
  db: Db;
  /** Called after the batch has really been stored. */
  onCreated: (batch: CheckBatch) => void;
}

/**
 * The first step of a deposit: tick the checks and cash that are going to the
 * bank together and turn them into a batch. Only ledger entries that are not
 * voided and not already in a batch are offered, so nothing can be deposited
 * twice.
 */
export default function NewBatchForm({ db, onCreated }: Props) {
  const toast = useToast();
  const base = useId();
  const form = useRef<HTMLFormElement>(null);
  const waiting = batchablePayments(db);

  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [label, setLabel] = useState('');
  const [preparedBy, setPreparedBy] = useState(db.settings.preparerName);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<{ selection?: string; preparedBy?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [focusProblem, setFocusProblem] = useState(0);

  // Only what is still waiting counts: a payment that was batched or voided in
  // another window since it was ticked leaves the selection, and the person is told.
  const chosen = waiting.filter(p => selected.has(p.id));
  const totalCents = sumCents(chosen.map(p => p.amountCents));
  const gone = selected.size - chosen.length;

  // A paper check recorded on two ledger lines has to go to the bank whole.
  const byCheck = new Map<string, Payment[]>();
  for (const p of waiting) {
    const key = checkKey(p);
    if (key !== null) byCheck.set(key, [...(byCheck.get(key) ?? []), p]);
  }
  const partOfSplit = (p: Payment): Payment[] => {
    const key = checkKey(p);
    const lines = key === null ? undefined : byCheck.get(key);
    return lines && lines.length > 1 ? lines : [];
  };
  const halfTicked = [...byCheck.values()].filter(lines =>
    lines.length > 1 && lines.some(p => selected.has(p.id)) && !lines.every(p => selected.has(p.id)));

  useEffect(() => {
    if (focusProblem > 0) form.current?.querySelector<HTMLElement>('[data-first-problem], [aria-invalid="true"]')?.focus();
  }, [focusProblem]);

  const choose = (ids: Iterable<string>) => {
    setSelected(new Set(ids));
    if (errors.selection) setErrors(e => ({ ...e, selection: undefined }));
  };
  const toggle = (id: string) => {
    const next = new Set(chosen.map(p => p.id));
    if (!next.delete(id)) next.add(id);
    choose(next);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problems: typeof errors = {};
    if (chosen.length === 0) problems.selection = 'Tick at least one check or amount of cash for the batch.';
    if (!preparedBy.trim()) problems.preparedBy = 'Enter the name of the person preparing the batch.';
    if (problems.selection || problems.preparedBy) {
      setErrors(problems);
      setFormError(null);
      setFocusProblem(n => n + 1);
      return;
    }
    const out = tryMutate(d => createBatch(d, { label, preparedBy, notes, paymentIds: chosen.map(p => p.id) }));
    if (!out.ok) {
      // Nothing was stored. Keep the ticks and everything typed, and say why.
      const code = out.cause instanceof DomainError ? out.cause.code : '';
      if (code === 'empty-batch') { setErrors({ selection: out.error }); setFocusProblem(n => n + 1); return; }
      if (code === 'preparer-required') { setErrors({ preparedBy: out.error }); setFocusProblem(n => n + 1); return; }
      setErrors({});
      setFormError(out.error);
      return;
    }
    toast.success(`Batch “${out.value.label}” created: ${countOf(chosen.length, 'payment', 'payments')}, ${formatCents(totalCents)}.`);
    setSelected(new Set());
    setLabel('');
    setNotes('');
    setErrors({});
    setFormError(null);
    onCreated(out.value);
  };

  if (waiting.length === 0) {
    return (
      <section aria-labelledby="new-batch-heading">
        <h2 id="new-batch-heading" className="sr-only">Checks and cash waiting to be deposited</h2>
        <EmptyState
          icon={<Inbox className="w-10 h-10" />}
          title="No checks or cash are waiting to be deposited"
          action={<Link to="/transactions" className="btn-secondary">Go to the Payments Ledger</Link>}
        >
          Checks and cash appear here as soon as they are on the Payments Ledger: from a registration, from a
          payment entered on the ledger, or from door money and donations saved on Rosters &amp; Attendance.
          Right now every check and cash payment is already in a batch. Card payments, refunds and voided
          entries never appear here.
        </EmptyState>
      </section>
    );
  }

  const cell = (id: string, children: ReactNode) => (
    <label htmlFor={id} className="block cursor-pointer">{children}</label>
  );

  return (
    <form ref={form} className="card space-y-5" onSubmit={submit} noValidate aria-labelledby="new-batch-heading">
      <div>
        <h2 id="new-batch-heading" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <FilePlus2 className="w-6 h-6 text-blue-800" aria-hidden="true" />
          Checks and cash waiting to be deposited
        </h2>
        <p className="text-base text-gray-800 mt-1">
          Tick each check and each amount of cash that is going to the bank in this deposit, then create the batch.
          Only checks and cash are listed; card payments, refunds and voided entries are never part of a deposit.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p aria-live="polite" aria-atomic="true" className="text-base text-gray-900">
          <strong>{chosen.length} of {waiting.length} selected</strong> · total {formatCents(totalCents)}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => choose(waiting.map(p => p.id))}>Select all</button>
          <button type="button" className="btn-secondary" onClick={() => choose([])}>Clear selection</button>
        </div>
      </div>

      {gone > 0 && (
        <Notice tone="warning">
          {countOf(gone, 'payment you had ticked is', 'payments you had ticked are')} no longer waiting
          (put in another batch, or voided, in the meantime) and {gone === 1 ? 'has' : 'have'} been left out.
        </Notice>
      )}

      <div
        role="group"
        aria-label="Payments to include in the batch"
        aria-describedby={errors.selection ? `${base}-selection-error` : undefined}
        className="overflow-x-auto -mx-2"
      >
        <table className="w-full min-w-[46rem]">
          <caption className="sr-only">Checks and cash on the ledger that are not yet in a deposit batch, oldest first</caption>
          <thead className="bg-gray-50">
            <tr>
              <th scope="col" className="table-header w-16">Include</th>
              <th scope="col" className="table-header">Payer</th>
              <th scope="col" className="table-header">Check or cash</th>
              <th scope="col" className="table-header">Date received</th>
              <th scope="col" className="table-header">For</th>
              <th scope="col" className="table-header text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {waiting.map((p, i) => {
              const id = `${base}-pay-${i}`;
              const who = payerInfo(db, p);
              const purpose = purposeOf(db, p);
              const on = selected.has(p.id);
              const split = partOfSplit(p);
              return (
                <tr key={p.id} className={on ? 'bg-blue-50' : undefined}>
                  <td className="table-cell">
                    <input
                      id={id}
                      type="checkbox"
                      className="checkbox"
                      checked={on}
                      onChange={() => toggle(p.id)}
                      aria-label={`Include ${who.name}, ${tenderWords(p)}, ${formatCents(p.amountCents)}, received ${formatDate(p.date)}`}
                      data-first-problem={errors.selection && i === 0 ? '' : undefined}
                    />
                  </td>
                  <th scope="row" className="table-cell text-left">
                    {cell(id, <>
                      <span className="font-semibold break-words">{who.name}</span>
                      {who.detail && <span className="block text-sm font-normal text-gray-800 break-words">{who.detail}</span>}
                    </>)}
                  </th>
                  <td className="table-cell">
                    {cell(id, <>
                      {tenderLabel(p)}
                      {split.length > 1 && <span className="block text-sm text-gray-800">This check is recorded on {split.length} lines</span>}
                    </>)}
                  </td>
                  <td className="table-cell whitespace-nowrap">{cell(id, formatDate(p.date))}</td>
                  <td className="table-cell">
                    {cell(id, <>
                      {p.category}
                      {purpose && <span className="block text-sm text-gray-800 break-words">{purpose}</span>}
                    </>)}
                  </td>
                  <td className="table-cell text-right tabular-nums font-semibold">{cell(id, formatCents(p.amountCents))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {errors.selection && (
        <p id={`${base}-selection-error`} role="alert" className="field-error">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />{errors.selection}
        </p>
      )}

      {halfTicked.map(lines => {
        const who = payerInfo(db, lines[0]);
        return (
          <Notice
            key={lines[0].id}
            tone="warning"
            title={`Only part of ${tenderWords(lines[0])} from ${who.name} is ticked`}
            action={
              <button type="button" className="btn-secondary" onClick={() => choose([...chosen.map(p => p.id), ...lines.map(p => p.id)])}>
                Tick the whole check
              </button>
            }
          >
            This check is recorded on {lines.length} ledger lines ({lines.map(p => formatCents(p.amountCents)).join(' and ')}).
            The whole check goes to the bank, so all of its lines belong in the same batch.
          </Notice>
        );
      })}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <TextField
          label="Batch label"
          optional
          autoComplete="off"
          help="For example “Fall registration checks”. Leave empty to name the batch after today's date."
          value={label}
          onChange={e => setLabel(e.target.value)}
        />
        <TextField
          label="Prepared by"
          autoComplete="name"
          help="Your name, as it should appear on the deposit report."
          value={preparedBy}
          onChange={e => { setPreparedBy(e.target.value); if (errors.preparedBy) setErrors(x => ({ ...x, preparedBy: undefined })); }}
          error={errors.preparedBy}
        />
      </div>
      <TextAreaField
        label="Notes for the treasurer"
        optional
        rows={2}
        value={notes}
        onChange={e => setNotes(e.target.value)}
      />

      {formError && (
        <Notice tone="danger" title="The batch was not created">
          {formError} Your selection and what you typed are still here.
        </Notice>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-300 pt-4">
        <p className="text-base text-gray-900">
          This batch: <strong>{countOf(chosen.length, 'payment', 'payments')}</strong>, <strong>{formatCents(totalCents)}</strong>
        </p>
        <button type="submit" className="btn-primary">
          <FilePlus2 className="w-5 h-5" aria-hidden="true" />Create batch
        </button>
      </div>
    </form>
  );
}
