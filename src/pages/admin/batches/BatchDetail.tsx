/**
 * One deposit batch: add checks and cash, see totals by method, count and
 * close it, and print the deposit summary. A closed batch is locked.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Lock, Printer } from 'lucide-react';
import { batchTotals, undepositedPayments } from '../../../core/ledger';
import type { Payment } from '../../../core/model';
import { formatCents, parseMoney } from '../../../core/money';
import { useAction, useAuth, useQuery, useRecord, useSettings, useStore } from '../../../core/react';
import { formatDate, isISODate, localISODate } from '../../../core/text';
import { CheckboxField, ConfirmDialog, EmptyState, MoneyField, Notice, TableBox, TextAreaField, TextField, useSave, useToast } from '../../../ui';
import { formatDateTime, personName, plural } from '../people/shared';
import { KIND_LABELS, batchClosed, tenderLabel } from '../payments/paymentText';
import { addToBatch, closeBatch, differenceWords, removeFromBatch } from './batchActions';

export function BatchDetail({ batchId, onBack }: { batchId: string; onBack: () => void }) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const { data: settings } = useSettings();
  const { data: batch, loading, error } = useRecord('batches', batchId);
  const payments = useQuery('payments');
  const people = useQuery('people');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const personById = useMemo(() => new Map(people.data.map(p => [p.id, p])), [people.data]);
  const inBatch = useMemo(
    () => payments.data.filter(p => p.batchId === batchId).sort((a, b) => a.receivedOn.localeCompare(b.receivedOn) || a.createdAt.localeCompare(b.createdAt)),
    [payments.data, batchId],
  );
  const waiting = useMemo(() => undepositedPayments(payments.data), [payments.data]);
  const totals = batchTotals(inBatch);
  const who = (p: Payment) => (p.personId ? personName(personById.get(p.personId)) : 'Not recorded');

  const back = (
    <button type="button" className="btn-ghost min-h-[44px] text-base -ml-3 print:hidden" onClick={onBack}>
      <ArrowLeft className="w-5 h-5" aria-hidden="true" />All deposit batches
    </button>
  );
  if (loading) return <p role="status" className="text-base">Loading…</p>;
  if (!batch) {
    return (
      <div className="space-y-4">
        {back}
        <Notice tone="danger" title="This batch could not be found">{error ?? 'It may have been removed.'}</Notice>
      </div>
    );
  }
  const closed = batchClosed(batch);

  const addChosen = async () => {
    const list = waiting.filter(p => chosen.has(p.id));
    setBusy(true);
    const out = await save(() => addToBatch(store, user, batch.id, list), `Added ${plural(list.length, 'payment')} to “${batch.label}”.`);
    setBusy(false);
    if (out.ok) setChosen(new Set());
  };
  const remove = async (p: Payment) => {
    setBusy(true);
    await save(() => removeFromBatch(store, user, batch.id, p), `Took ${formatCents(p.amountCents)} from ${who(p)} out of the batch.`);
    setBusy(false);
  };
  const chosenTotal = waiting.filter(p => chosen.has(p.id)).reduce((s, p) => s + p.amountCents, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        {back}
        <button type="button" className="btn-secondary" onClick={() => window.print()} disabled={inBatch.length === 0}>
          <Printer className="w-5 h-5" aria-hidden="true" />Print deposit summary
        </button>
      </div>

      {closed && (
        <div className="print:hidden">
          <Notice tone="info" title="This batch is closed">
            <span className="inline-flex items-center gap-2"><Lock className="w-4 h-4" aria-hidden="true" />
              Closed for deposit on {formatDate(batch.depositedOn ?? '')}. Payments can no longer be added or removed.</span>
          </Notice>
        </div>
      )}

      {/* The deposit summary: what prints. */}
      <article className="card text-black print:shadow-none print:border-0 print:p-0" aria-labelledby="deposit-heading">
        <header className="border-b-2 border-black pb-3 flex flex-wrap items-start justify-between gap-4">
          <div>
            {settings?.org.name && <p className="text-xl font-extrabold">{settings.org.name}</p>}
            <h1 id="deposit-heading" className="text-2xl font-bold">Deposit: {batch.label}</h1>
          </div>
          <dl className="text-base grid grid-cols-[auto_1fr] gap-x-3">
            <dt className="font-semibold">Prepared by</dt><dd>{batch.preparedByName}</dd>
            <dt className="font-semibold">Prepared</dt><dd>{formatDateTime(batch.preparedAt)}</dd>
            <dt className="font-semibold">Status</dt><dd>{closed ? `Closed, deposit on ${formatDate(batch.depositedOn ?? '')}` : 'Open'}</dd>
          </dl>
        </header>
        {batch.notes && <p className="mt-3 text-base whitespace-pre-wrap">{batch.notes}</p>}

        {inBatch.length === 0 ? (
          <p className="mt-4 text-base">There is nothing in this batch yet.</p>
        ) : (
          <TableBox className="mt-4">
            <table className="w-full min-w-[40rem] print:min-w-0">
              <caption className="sr-only">Checks and cash in {batch.label}</caption>
              <thead className="border-b-2 border-black">
                <tr>
                  <th scope="col" className="table-header text-black">No.</th>
                  <th scope="col" className="table-header text-black">From</th>
                  <th scope="col" className="table-header text-black">Check or cash</th>
                  <th scope="col" className="table-header text-black">For</th>
                  <th scope="col" className="table-header text-black">Received</th>
                  <th scope="col" className="table-header text-black text-right">Amount</th>
                  {!closed && <th scope="col" className="table-header print:hidden"><span className="sr-only">Change</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-300">
                {inBatch.map((p, i) => (
                  <tr key={p.id}>
                    <td className="table-cell text-base">{i + 1}</td>
                    <th scope="row" className="table-cell text-base text-left font-normal">{who(p)}</th>
                    <td className="table-cell text-base">{tenderLabel(p)}</td>
                    <td className="table-cell text-base">{KIND_LABELS[p.kind]}</td>
                    <td className="table-cell text-base whitespace-nowrap">{formatDate(p.receivedOn)}</td>
                    <td className="table-cell text-base text-right tabular-nums">{formatCents(p.amountCents)}</td>
                    {!closed && (
                      <td className="table-cell text-base print:hidden">
                        <button
                          type="button"
                          className="btn-ghost min-h-[44px] text-base"
                          disabled={busy}
                          onClick={() => { void remove(p); }}
                          aria-label={`Take line ${i + 1}, ${who(p)}, ${formatCents(p.amountCents)}, out of this batch`}
                        >
                          Take out
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableBox>
        )}

        <dl className="mt-4 border-t-2 border-black pt-3 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-base max-w-md ml-auto">
          <dt>Checks ({totals.checkCount})</dt><dd className="text-right tabular-nums">{formatCents(totals.checkCents)}</dd>
          <dt>Cash ({totals.cashCount})</dt><dd className="text-right tabular-nums">{formatCents(totals.cashCents)}</dd>
          {totals.otherCount > 0 && (<><dt>Other ({totals.otherCount})</dt><dd className="text-right tabular-nums">{formatCents(totals.otherCents)}</dd></>)}
          <dt className="font-bold">Expected total</dt><dd className="text-right tabular-nums font-bold">{formatCents(totals.expectedCents)}</dd>
          {closed && batch.countedCents !== null && batch.countedCents !== undefined && (
            <>
              <dt className="font-bold">Counted</dt><dd className="text-right tabular-nums font-bold">{formatCents(batch.countedCents)}</dd>
              <dt>Difference</dt><dd className="text-right">{differenceWords(batch.countedCents - totals.expectedCents)}</dd>
            </>
          )}
        </dl>

        <section className="mt-6 text-base hidden print:grid grid-cols-2 gap-x-10 gap-y-4" aria-label="Signatures">
          {['Counted by', 'Deposited by'].map(l => (
            <div key={l} className="space-y-3">
              {[l, 'Signature', 'Date'].map(x => (
                <div key={x} className="flex items-end gap-2"><span>{x}</span><span className="flex-1 border-b border-black min-h-[1.75rem]" /></div>
              ))}
            </div>
          ))}
        </section>
      </article>

      {!closed && (
        <section aria-labelledby="add-heading" className="card space-y-4 print:hidden">
          <h2 id="add-heading" className="text-xl font-bold text-gray-900">Add checks and cash</h2>
          {waiting.length === 0 ? (
            <EmptyState title="Nothing waiting">Every check and cash payment received is already in a batch.</EmptyState>
          ) : (
            <>
              <CheckboxField
                label={`Choose all ${plural(waiting.length, 'payment')} waiting (${formatCents(waiting.reduce((s, p) => s + p.amountCents, 0))})`}
                checked={chosen.size === waiting.length}
                onChange={e => setChosen(e.target.checked ? new Set(waiting.map(p => p.id)) : new Set())}
              />
              <ul className="divide-y divide-gray-200 border border-gray-200 rounded-lg">
                {waiting.map(p => (
                  <li key={p.id} className="px-3 py-2">
                    <CheckboxField
                      label={`${formatDate(p.receivedOn)}: ${formatCents(p.amountCents)}, ${tenderLabel(p)}, from ${who(p)}`}
                      checked={chosen.has(p.id)}
                      onChange={e => setChosen(s => { const n = new Set(s); if (e.target.checked) n.add(p.id); else n.delete(p.id); return n; })}
                    />
                  </li>
                ))}
              </ul>
              <button type="button" className="btn-primary" disabled={busy || chosen.size === 0} onClick={() => { void addChosen(); }}>
                {chosen.size === 0 ? 'Add the chosen payments' : `Add ${plural(chosen.size, 'payment')} (${formatCents(chosenTotal)})`}
              </button>
            </>
          )}
        </section>
      )}

      {!closed && inBatch.length > 0 && (
        <CloseForm batchId={batch.id} version={batch.version} label={batch.label} expectedCents={totals.expectedCents} />
      )}
    </div>
  );
}

function CloseForm({ batchId, version, label, expectedCents }: { batchId: string; version: number; label: string; expectedCents: number }) {
  const store = useStore();
  const { user } = useAuth();
  const run = useAction();
  const toast = useToast();
  const [counted, setCounted] = useState('');
  const [date, setDate] = useState(localISODate());
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const typed = counted.trim();
  const cents = typed === '' ? null : parseMoney(typed);
  const diff = cents === null ? null : cents - expectedCents;

  const check = (ev: FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (typed === '') e.counted = 'Enter the total you counted.';
    else if (cents === null) e.counted = 'This is not an amount of money. Enter it like 255.00.';
    if (!isISODate(date)) e.date = 'Enter the deposit date.';
    if (diff !== null && diff !== 0 && !note.trim()) e.note = 'The count does not match the expected total. Explain the difference here.';
    setErrors(e);
    if (Object.keys(e).length === 0) setConfirming(true);
  };

  const close = async () => {
    setConfirming(false);
    setFailure(null);
    const out = await run(() => closeBatch(store, user, batchId, { countedCents: cents!, depositedOn: date, note, expectedCents, version }));
    if (out.ok) toast.success(`“${label}” is closed and locked.`);
    else setFailure(out.error ?? 'Nothing was saved.');
  };

  return (
    <form onSubmit={check} noValidate className="card space-y-4 print:hidden" aria-labelledby="close-heading">
      <h2 id="close-heading" className="text-xl font-bold text-gray-900">Count and close</h2>
      <p className="text-base text-gray-800">
        Count the checks and cash, or copy the total from the bank's deposit slip. The expected total is {formatCents(expectedCents)}.
        Closing locks the batch.
      </p>
      {failure && <Notice tone="danger" title="The batch was not closed">{failure} What you entered is still here.</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <MoneyField label="Total counted" help="Type it from your count; it is not filled in for you." value={counted} onChange={e => { setCounted(e.target.value); setErrors(x => ({ ...x, counted: '' })); }} error={errors.counted} />
        <TextField label="Deposit date" type="date" value={date} onChange={e => setDate(e.target.value)} error={errors.date} />
      </div>
      <p
        aria-live="polite"
        className={`flex items-start gap-2 text-base font-semibold rounded-lg border px-3 py-2 ${
          diff === null ? 'border-gray-400 bg-gray-50' : diff === 0 ? 'border-green-600 bg-green-50 text-green-950' : 'border-amber-500 bg-amber-50 text-amber-950'}`}
      >
        {diff === 0 && <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />}
        {diff !== null && diff !== 0 && <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />}
        <span>{diff === null ? 'Enter the total counted to compare it with the expected total.' : differenceWords(diff)}</span>
      </p>
      <TextAreaField
        label="Note"
        optional={!(diff !== null && diff !== 0)}
        rows={2}
        help="Needed only when the count does not match, for example “one $5 bill short; recounted twice”."
        value={note}
        onChange={e => { setNote(e.target.value); setErrors(x => ({ ...x, note: '' })); }}
        error={errors.note}
      />
      <div className="flex justify-end">
        <button type="submit" className="btn-primary"><Lock className="w-5 h-5" aria-hidden="true" />Close the batch</button>
      </div>
      {confirming && cents !== null && (
        <ConfirmDialog
          title="Close this batch?"
          confirmLabel="Close and lock"
          onCancel={() => setConfirming(false)}
          onConfirm={() => { void close(); }}
        >
          <p>Expected {formatCents(expectedCents)}, counted {formatCents(cents)}: {differenceWords(cents - expectedCents).toLowerCase()}.</p>
          <p>Once closed, payments cannot be added to or taken out of “{label}”.</p>
        </ConfirmDialog>
      )}
    </form>
  );
}
