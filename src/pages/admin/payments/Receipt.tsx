/** A printable receipt for one payment or refund. Only the receipt is printed. */
import { ArrowLeft, Printer } from 'lucide-react';
import { registrationAccount } from '../../../core/ledger';
import { formatCents } from '../../../core/money';
import { useQuery, useRecord, useSettings } from '../../../core/react';
import { formatDate, localISODate } from '../../../core/text';
import { Notice } from '../../../ui';
import { formatDateTime, personName } from '../people/shared';
import { KIND_LABELS, receiptNumber, tenderLabel } from './paymentText';

export function Receipt({ paymentId, onBack }: { paymentId: string; onBack: () => void }) {
  const { data: settings } = useSettings();
  const { data: payment, loading, error } = useRecord('payments', paymentId);
  const { data: person } = useRecord('people', payment?.personId ?? null);
  const { data: reg } = useRecord('registrations', payment?.registrationId ?? null);
  const regPayments = useQuery('payments', { where: { registrationId: payment?.registrationId ?? '__none__' } });
  const enrolls = useQuery('enrollments', { where: { registrationId: payment?.registrationId ?? '__none__' } });
  const offerings = useQuery('offerings');

  const back = (
    <button type="button" className="btn-ghost min-h-[44px] text-base -ml-3" onClick={onBack}>
      <ArrowLeft className="w-5 h-5" aria-hidden="true" />Back to payments
    </button>
  );
  if (loading) return <p role="status" className="text-base">Loading…</p>;
  if (!payment) {
    return (
      <div className="space-y-4">
        {back}
        <Notice tone="danger" title="This payment could not be found">{error ?? 'It may have been removed.'}</Notice>
      </div>
    );
  }

  const org = settings?.org;
  const refund = payment.amountCents < 0;
  const titles = enrolls.data
    .filter(e => e.status !== 'cancelled')
    .map(e => offerings.data.find(o => o.id === e.offeringId))
    .filter(Boolean)
    .map(o => `${o!.number} ${o!.title}`);
  const after = reg ? registrationAccount(reg, regPayments.data) : null;
  const address = [org?.street, [org?.city, org?.state].filter(Boolean).join(', '), org?.zip].filter(Boolean).join(' ');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        {back}
        <button type="button" className="btn-primary" onClick={() => window.print()}>
          <Printer className="w-5 h-5" aria-hidden="true" />Print receipt
        </button>
      </div>
      <article className="card max-w-2xl text-black print:shadow-none print:border-0 print:p-0" aria-labelledby="receipt-heading">
        <header className="border-b-2 border-black pb-3">
          {org?.name && <p className="text-xl font-extrabold">{org.name}</p>}
          {address && <p className="text-base">{address}</p>}
          {(org?.phone || org?.email) && <p className="text-base">{[org?.phone, org?.email].filter(Boolean).join(' · ')}</p>}
          <h1 id="receipt-heading" className="text-2xl font-bold mt-2">{refund ? 'Refund receipt' : 'Receipt'}</h1>
        </header>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-base">
          <dt className="font-semibold">Receipt number</dt><dd className="font-mono">{receiptNumber(payment)}</dd>
          <dt className="font-semibold">{refund ? 'Refunded on' : 'Received on'}</dt><dd>{formatDate(payment.receivedOn)}</dd>
          <dt className="font-semibold">{refund ? 'Refunded to' : 'Received from'}</dt><dd>{person ? personName(person) : 'Not recorded'}</dd>
          <dt className="font-semibold">Amount</dt><dd className="text-xl font-bold tabular-nums">{formatCents(Math.abs(payment.amountCents))}</dd>
          <dt className="font-semibold">Paid by</dt><dd>{tenderLabel(payment)}</dd>
          <dt className="font-semibold">For</dt>
          <dd>
            {KIND_LABELS[payment.kind]}
            {reg && <span className="block">Registration {reg.confirmationCode}</span>}
            {titles.length > 0 && <span className="block">{titles.join('; ')}</span>}
          </dd>
          {payment.reversesPaymentId && (<><dt className="font-semibold">Note</dt><dd>This entry corrects an earlier one. {payment.notes}</dd></>)}
          {after && (
            <>
              <dt className="font-semibold">Balance on this registration</dt>
              <dd>{after.balanceCents > 0 ? `${formatCents(after.balanceCents)} still to pay` : after.balanceCents < 0 ? `Credit of ${formatCents(-after.balanceCents)}` : 'Paid in full'}</dd>
            </>
          )}
        </dl>
        <p className="mt-6 text-base">Recorded {formatDateTime(payment.createdAt)}. Printed {formatDate(localISODate())}. Thank you.</p>
      </article>
    </div>
  );
}
