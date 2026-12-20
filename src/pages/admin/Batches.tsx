/**
 * Deposit batches (#/admin/batches, batches.manage): checks and cash grouped
 * for one trip to the bank. One batch opens at ?batch=<id>.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Landmark, Plus } from 'lucide-react';
import { batchTotals, undepositedPayments } from '../../core/ledger';
import { formatCents } from '../../core/money';
import { useAction, useAuth, useQuery, useStore } from '../../core/react';
import { formatDate, localISODate } from '../../core/text';
import { EmptyState, Modal, Notice, PageHeader, Stat, TextAreaField, TextField, useToast } from '../../ui';
import { BatchDetail } from './batches/BatchDetail';
import { createBatch } from './batches/batchActions';
import { batchClosed } from './payments/paymentText';
import { formatDateTime, plural } from './people/shared';

export default function Batches() {
  const [params, setParams] = useSearchParams();
  const id = params.get('batch');
  if (id) return <BatchDetail key={id} batchId={id} onBack={() => setParams({})} />;
  return <BatchList onOpen={b => setParams({ batch: b })} />;
}

function BatchList({ onOpen }: { onOpen: (id: string) => void }) {
  const batches = useQuery('batches');
  const payments = useQuery('payments');
  const [creating, setCreating] = useState(false);
  const waiting = useMemo(() => undepositedPayments(payments.data), [payments.data]);
  const rows = useMemo(() => batches.data
    .map(b => ({ b, t: batchTotals(payments.data.filter(p => p.batchId === b.id)) }))
    .sort((x, y) => Number(batchClosed(x.b)) - Number(batchClosed(y.b)) || y.b.preparedAt.localeCompare(x.b.preparedAt)),
  [batches.data, payments.data]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deposit batches"
        description="Group the checks and cash received for one trip to the bank, count them, and close the batch when it is deposited."
        actions={
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            <Plus className="w-5 h-5" aria-hidden="true" />Start a new batch
          </button>
        }
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Checks and cash waiting" value={formatCents(waiting.reduce((s, p) => s + p.amountCents, 0))} hint={plural(waiting.length, 'payment')} />
        <Stat label="Open batches" value={rows.filter(r => !batchClosed(r.b)).length} />
        <Stat label="Closed batches" value={rows.filter(r => batchClosed(r.b)).length} />
      </div>
      {batches.error && <Notice tone="danger" title="The batches could not be loaded">{batches.error}</Notice>}
      {!batches.loading && rows.length === 0 ? (
        <EmptyState icon={<Landmark className="w-10 h-10" />} title="No deposit batches yet">
          Start a batch, then add the checks and cash waiting to be deposited.
        </EmptyState>
      ) : (
        <div className="card p-0 overflow-x-auto">
          <table className="w-full min-w-[40rem]">
            <caption className="sr-only">Deposit batches</caption>
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="table-header">Batch</th>
                <th scope="col" className="table-header">Prepared</th>
                <th scope="col" className="table-header">Status</th>
                <th scope="col" className="table-header text-right">Payments</th>
                <th scope="col" className="table-header text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {rows.map(({ b, t }) => (
                <tr key={b.id}>
                  <th scope="row" className="table-cell text-base text-left">
                    <button type="button" className="btn-ghost min-h-[44px] -ml-3 text-base" onClick={() => onOpen(b.id)}>{b.label}</button>
                  </th>
                  <td className="table-cell text-base">{b.preparedByName}, {formatDateTime(b.preparedAt)}</td>
                  <td className="table-cell text-base">{batchClosed(b) ? `Closed, deposit on ${formatDate(b.depositedOn ?? '')}` : 'Open'}</td>
                  <td className="table-cell text-base text-right tabular-nums">{t.count}</td>
                  <td className="table-cell text-base text-right tabular-nums">{formatCents(t.expectedCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <NewBatch onClose={() => setCreating(false)} onCreated={id => { setCreating(false); onOpen(id); }} />}
    </div>
  );
}

function NewBatch({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const store = useStore();
  const { user } = useAuth();
  const run = useAction();
  const toast = useToast();
  const [label, setLabel] = useState(`Deposit ${formatDate(localISODate())}`);
  const [by, setBy] = useState(user?.displayName ?? '');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!label.trim()) e.label = 'Give the batch a name, for example the date.';
    if (!by.trim()) e.by = 'Enter your name.';
    setErrors(e);
    if (Object.keys(e).length > 0 || saving) return;
    setSaving(true);
    const out = await run(() => createBatch(store, user, { label, preparedByName: by, notes }));
    setSaving(false);
    if (out.ok && out.value) { toast.success(`Started “${out.value.label}”.`); onCreated(out.value.id); }
    else setFailure(out.error ?? 'Nothing was saved.');
  };

  return (
    <Modal
      title="Start a new deposit batch"
      onClose={onClose}
      dismissible={!saving}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="new-batch" className="btn-primary" disabled={saving}>Start batch</button>
        </>
      }
    >
      <form id="new-batch" onSubmit={submit} noValidate className="space-y-4">
        {failure && <Notice tone="danger" title="Not saved">{failure}</Notice>}
        <TextField label="Name of the batch" value={label} onChange={e => setLabel(e.target.value)} error={errors.label} />
        <TextField label="Prepared by" value={by} onChange={e => setBy(e.target.value)} error={errors.by} />
        <TextAreaField label="Notes" optional rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
      </form>
    </Modal>
  );
}
