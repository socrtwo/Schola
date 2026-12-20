/**
 * Payments (#/admin/payments, payments.view; recording needs payments.record).
 * The list with filters and totals, recording a payment or refund, corrections
 * by offsetting entries, and a printable receipt (?receipt=<id>).
 */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Receipt as ReceiptIcon, Wallet } from 'lucide-react';
import { isDepositable, paymentTermId, reversedPaymentIds, totalsByMethod } from '../../core/ledger';
import type { Payment, PaymentMethod } from '../../core/model';
import { formatCents } from '../../core/money';
import { usePermission, useQuery } from '../../core/react';
import { formatDate, normalizeName } from '../../core/text';
import { CheckboxField, EmptyState, Notice, PageHeader, SelectField, Stat, TextField, useToast } from '../../ui';
import { CorrectDialog } from './payments/CorrectDialog';
import { PaymentForm, type PaymentPrefill } from './payments/PaymentForm';
import { KIND_LABELS, METHOD_LABELS, batchClosed, receiptNumber, tenderLabel } from './payments/paymentText';
import { Receipt } from './payments/Receipt';
import { personName, plural } from './people/shared';

const PAGE = 100;
const METHODS: PaymentMethod[] = ['check', 'cash', 'card', 'paypal', 'stripe', 'bank', 'other'];

export default function Payments() {
  const [params, setParams] = useSearchParams();
  const receiptId = params.get('receipt');
  if (receiptId) return <Receipt paymentId={receiptId} onBack={() => setParams({})} />;
  return <PaymentList onReceipt={id => setParams({ receipt: id })} />;
}

function PaymentList({ onReceipt }: { onReceipt: (id: string) => void }) {
  const toast = useToast();
  const canRecord = usePermission('payments.record');
  const payments = useQuery('payments');
  const people = useQuery('people');
  const regs = useQuery('registrations');
  const terms = useQuery('terms');
  const batches = useQuery('batches');
  const [termId, setTermId] = useState('');
  const [method, setMethod] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [name, setName] = useState('');
  const [undeposited, setUndeposited] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [form, setForm] = useState<PaymentPrefill | null>(null);
  const [correcting, setCorrecting] = useState<Payment | null>(null);
  const [lastSaved, setLastSaved] = useState<Payment | null>(null);

  const personById = useMemo(() => new Map(people.data.map(p => [p.id, p])), [people.data]);
  const batchById = useMemo(() => new Map(batches.data.map(b => [b.id, b])), [batches.data]);
  const regById = useMemo(() => new Map(regs.data.map(r => [r.id, r])), [regs.data]);
  const regTerm = useMemo(() => new Map(regs.data.map(r => [r.id, r.termId])), [regs.data]);
  const reversed = useMemo(() => reversedPaymentIds(payments.data), [payments.data]);

  const filtered = useMemo(() => {
    const words = normalizeName(name);
    return payments.data.filter(p => {
      if (termId === 'none' ? paymentTermId(p, regTerm) !== null : termId && paymentTermId(p, regTerm) !== termId) return false;
      if (method && p.method !== method) return false;
      if (from && p.receivedOn < from) return false;
      if (to && p.receivedOn > to) return false;
      if (undeposited) {
        const b = p.batchId ? batchById.get(p.batchId) : undefined;
        if (!isDepositable(p, reversed) || (b && batchClosed(b))) return false;
      }
      if (words) {
        const who = p.personId ? personById.get(p.personId) : undefined;
        if (!who || !normalizeName(`${who.firstName} ${who.lastName}`).includes(words)) return false;
      }
      return true;
    }).sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.createdAt.localeCompare(a.createdAt));
  }, [payments.data, termId, method, from, to, undeposited, name, regTerm, batchById, reversed, personById]);
  const totals = totalsByMethod(filtered);
  const online = totals.byMethod.card.cents + totals.byMethod.paypal.cents + totals.byMethod.stripe.cents + totals.byMethod.bank.cents;

  const depositText = (p: Payment): string => {
    if (p.batchId) {
      const b = batchById.get(p.batchId);
      if (!b) return 'In a deposit';
      return batchClosed(b) ? `Deposited (${b.label})` : `In batch “${b.label}”`;
    }
    return isDepositable(p, reversed) ? 'Not yet deposited' : '';
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments"
        description="Money received and refunds paid back. Mistakes are corrected with an offsetting entry, so the history is never changed."
        actions={canRecord ? (
          <>
            <button type="button" className="btn-primary" onClick={() => setForm({})}>
              <Plus className="w-5 h-5" aria-hidden="true" />Record a payment
            </button>
            <button type="button" className="btn-secondary" onClick={() => setForm({ mode: 'refund' })}>Record a refund</button>
          </>
        ) : undefined}
      />

      {lastSaved && (
        <Notice
          tone="success"
          title={lastSaved.amountCents < 0 ? 'Refund recorded' : 'Payment recorded'}
          action={<button type="button" className="btn-secondary" onClick={() => onReceipt(lastSaved.id)}><ReceiptIcon className="w-5 h-5" aria-hidden="true" />Print a receipt</button>}
        >
          {formatCents(Math.abs(lastSaved.amountCents))}, {tenderLabel(lastSaved)}
          {lastSaved.personId ? `, ${personName(personById.get(lastSaved.personId))}` : ''}. Receipt number {receiptNumber(lastSaved)}.
        </Notice>
      )}

      <section aria-labelledby="filters-heading" className="card space-y-4 print:hidden">
        <h2 id="filters-heading" className="text-lg font-semibold text-gray-900">Show</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <SelectField label="Term" value={termId} onChange={e => { setTermId(e.target.value); setShown(PAGE); }}>
            <option value="">All terms</option>
            {terms.data.slice().sort((a, b) => b.sequence - a.sequence).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="none">Not for a term</option>
          </SelectField>
          <SelectField label="How paid" value={method} onChange={e => { setMethod(e.target.value); setShown(PAGE); }}>
            <option value="">Any way</option>
            {METHODS.map(m => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
          </SelectField>
          <TextField label="Person's name" type="search" optional value={name} onChange={e => { setName(e.target.value); setShown(PAGE); }} />
          <TextField label="From" type="date" optional value={from} onChange={e => { setFrom(e.target.value); setShown(PAGE); }} />
          <TextField label="To" type="date" optional value={to} onChange={e => { setTo(e.target.value); setShown(PAGE); }} />
          <div className="flex items-end pb-2">
            <CheckboxField label="Only checks and cash not yet deposited" checked={undeposited} onChange={e => { setUndeposited(e.target.checked); setShown(PAGE); }} />
          </div>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-live="polite">
        <Stat label="Total shown" value={formatCents(totals.totalCents)} hint={plural(totals.count, 'entry', 'entries')} />
        <Stat label="Checks" value={formatCents(totals.byMethod.check.cents)} hint={plural(totals.byMethod.check.count, 'entry', 'entries')} />
        <Stat label="Cash" value={formatCents(totals.byMethod.cash.cents)} hint={plural(totals.byMethod.cash.count, 'entry', 'entries')} />
        <Stat label="Card, online and bank" value={formatCents(online)} />
      </div>

      {payments.error && <Notice tone="danger" title="The payments could not be loaded">{payments.error}</Notice>}
      {!payments.loading && filtered.length === 0 ? (
        <EmptyState icon={<Wallet className="w-10 h-10" />} title={payments.data.length === 0 ? 'No payments yet' : 'No payments match'}>
          {payments.data.length === 0 ? 'Payments appear here as they are recorded.' : 'Try fewer filters.'}
        </EmptyState>
      ) : (
        <div className="card p-0 overflow-x-auto">
          <table className="w-full min-w-[48rem]">
            <caption className="sr-only">Payments</caption>
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="table-header">Received</th>
                <th scope="col" className="table-header">Person</th>
                <th scope="col" className="table-header">For</th>
                <th scope="col" className="table-header">How</th>
                <th scope="col" className="table-header text-right">Amount</th>
                <th scope="col" className="table-header">Deposit</th>
                <th scope="col" className="table-header"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filtered.slice(0, shown).map(p => {
                const who = p.personId ? personById.get(p.personId) : undefined;
                const reg = p.registrationId ? regById.get(p.registrationId) : undefined;
                const isReversed = reversed.has(p.id);
                return (
                  <tr key={p.id} className={isReversed ? 'bg-gray-50' : undefined}>
                    <td className="table-cell text-base whitespace-nowrap">{formatDate(p.receivedOn)}</td>
                    <th scope="row" className="table-cell text-base text-left font-normal">{who ? personName(who) : 'Not recorded'}</th>
                    <td className="table-cell text-base">
                      {KIND_LABELS[p.kind] ?? p.kind}
                      {reg && <span className="block text-base text-gray-700">Registration {reg.confirmationCode}</span>}
                      {p.reversesPaymentId && <span className="block text-base font-semibold text-gray-800">Correcting entry</span>}
                      {isReversed && <span className="block text-base font-semibold text-gray-800">Cancelled out by a correction</span>}
                    </td>
                    <td className="table-cell text-base">{tenderLabel(p)}</td>
                    <td className="table-cell text-base text-right tabular-nums">{formatCents(p.amountCents)}</td>
                    <td className="table-cell text-base">{depositText(p)}</td>
                    <td className="table-cell text-base">
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          className="btn-ghost min-h-[44px] text-base"
                          onClick={() => onReceipt(p.id)}
                          aria-label={`Receipt for ${formatCents(p.amountCents)} on ${formatDate(p.receivedOn)}`}
                        >
                          Receipt
                        </button>
                        {canRecord && !p.reversesPaymentId && !isReversed && (
                          <button
                            type="button"
                            className="btn-ghost min-h-[44px] text-base"
                            onClick={() => setCorrecting(p)}
                            aria-label={`Correct the ${formatCents(p.amountCents)} entry of ${formatDate(p.receivedOn)}`}
                          >
                            Correct
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length > shown && (
            <div className="p-4 border-t border-gray-200 flex items-center gap-4 flex-wrap">
              <p className="text-base text-gray-800">Showing {shown} of {filtered.length}.</p>
              <button type="button" className="btn-secondary" onClick={() => setShown(n => n + PAGE)}>Show more</button>
            </div>
          )}
        </div>
      )}

      {form && (
        <PaymentForm
          people={people.data}
          registrations={regs.data}
          payments={payments.data}
          terms={terms.data}
          prefill={form}
          onClose={() => setForm(null)}
          onSaved={p => {
            setForm(null);
            setLastSaved(p);
            toast.success(p.amountCents < 0 ? `Refund of ${formatCents(-p.amountCents)} recorded.` : `Payment of ${formatCents(p.amountCents)} recorded.`);
          }}
        />
      )}
      {correcting && (
        <CorrectDialog
          payment={correcting}
          person={correcting.personId ? personById.get(correcting.personId) : undefined}
          batch={correcting.batchId ? batchById.get(correcting.batchId) : undefined}
          onClose={() => setCorrecting(null)}
          onDone={(_reversal, recordCorrect) => {
            const original = correcting;
            setCorrecting(null);
            toast.success(`The ${formatCents(original.amountCents)} entry is cancelled out.`);
            if (recordCorrect) {
              setForm({
                mode: original.kind === 'refund' ? 'refund' : 'payment',
                personId: original.personId, registrationId: original.registrationId, kind: original.kind,
                method: original.method, checkNumber: original.checkNumber,
              });
            }
          }}
        />
      )}
    </div>
  );
}
