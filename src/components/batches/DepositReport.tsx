import { X } from 'lucide-react';
import { formatCents } from '../../domain/money';
import { formatDate, localISODate } from '../../domain/text';
import type { Db, Payment } from '../../domain/types';
import type { BatchSummary } from '../../store/batches';
import { PRINT_DOC_CLASS, PrintScope } from '../rosters/PrintScope';
import { checksText, countOf, dateTime, payerInfo, purposeOf, sameCheckAs, statusWord, tenderLabel, varianceWords } from './format';

interface Props {
  db: Db;
  /** Lines and totals of the batch, from the store. Every figure printed comes from here. */
  summary: BatchSummary;
  /** Given for an open batch: adds a "Remove" button to each line (never printed). */
  onRemove?: (payment: Payment) => void;
}

/** A labelled line to write on by hand. */
function WriteLine({ label }: { label: string }) {
  return (
    <div className="flex items-end gap-2">
      <span className="shrink-0">{label}</span>
      <span className="flex-1 border-b border-black min-h-[1.75rem]" />
    </div>
  );
}

/**
 * The treasurer's deposit report. It is shown on screen as it will print, and
 * when printing it is the only thing on the paper: black on white, with the
 * organisation's name, the date, every check and amount of cash, and the total.
 */
export default function DepositReport({ db, summary, onRemove }: Props) {
  const { batch, payments } = summary;
  const orgName = db.settings.orgName.trim();
  const reconciled = batch.status === 'reconciled';
  const sameCheck = sameCheckAs(payments);
  const cell = 'px-2 py-1.5 border-b border-gray-500 align-top text-sm text-black';
  const head = 'px-2 py-1.5 border-b-2 border-black text-left text-sm font-bold text-black';
  const spanBeforeAmount = 5;

  return (
    <article
      className={`${PRINT_DOC_CLASS} card text-black print:shadow-none print:border-0 print:rounded-none print:p-0`}
      aria-labelledby="deposit-report-heading"
    >
      <PrintScope />
      <header className="border-b-2 border-black pb-3 flex flex-wrap items-start justify-between gap-x-8 gap-y-2">
        <div className="min-w-0">
          {orgName && <p className="text-xl font-extrabold break-words">{orgName}</p>}
          <h2 id="deposit-report-heading" className="text-lg font-bold break-words">Deposit report: {batch.label}</h2>
          <p className="text-sm">For the treasurer. Keep this page with the bank's deposit receipt.</p>
        </div>
        <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <dt className="font-semibold">Prepared by</dt><dd>{batch.preparedBy || 'Name not recorded'}</dd>
          <dt className="font-semibold">Date prepared</dt><dd>{dateTime(batch.preparedAt)}</dd>
          <dt className="font-semibold">Status</dt><dd>{statusWord(batch)}</dd>
          <dt className="font-semibold">Printed</dt><dd>{formatDate(localISODate())}</dd>
        </dl>
      </header>

      {batch.notes && (
        <p className="mt-3 text-sm border border-gray-500 rounded px-3 py-2 whitespace-pre-wrap break-words">
          <span className="font-semibold">Notes from the preparer: </span>{batch.notes}
        </p>
      )}

      <div className="overflow-x-auto print:overflow-visible mt-4">
        <table className="w-full min-w-[42rem] print:min-w-0 border-collapse">
          <caption className="sr-only">Checks and cash in {batch.label}</caption>
          <thead>
            <tr>
              <th scope="col" className={`${head} w-10`}>No.</th>
              <th scope="col" className={head}>Payer</th>
              <th scope="col" className={head}>Check or cash</th>
              <th scope="col" className={head}>For</th>
              <th scope="col" className={head}>Received</th>
              <th scope="col" className={`${head} text-right`}>Amount</th>
              {onRemove && <th scope="col" className={`${head} print:hidden`}>Change</th>}
            </tr>
          </thead>
          <tbody>
            {payments.map((p, i) => {
              const who = payerInfo(db, p);
              const purpose = purposeOf(db, p);
              const partOf = sameCheck.get(p.id);
              return (
                <tr key={p.id}>
                  <td className={cell}>{i + 1}</td>
                  <th scope="row" className={`${cell} text-left font-normal`}>
                    <span className="font-semibold break-words">{who.name}</span>
                    {who.detail && <span className="block break-words">{who.detail}</span>}
                  </th>
                  <td className={cell}>
                    {tenderLabel(p)}
                    {partOf !== undefined && <span className="block">Same check as line {partOf}</span>}
                  </td>
                  <td className={cell}>
                    {p.category}
                    {purpose && <span className="block break-words">{purpose}</span>}
                  </td>
                  <td className={`${cell} whitespace-nowrap`}>{formatDate(p.date)}</td>
                  <td className={`${cell} text-right tabular-nums font-semibold`}>{formatCents(p.amountCents)}</td>
                  {onRemove && (
                    <td className={`${cell} print:hidden`}>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => onRemove(p)}
                        aria-label={`Remove line ${i + 1}, ${who.name}, ${formatCents(p.amountCents)}, from this batch`}
                      >
                        <X className="w-4 h-4" aria-hidden="true" />Remove
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
            {payments.length === 0 && (
              <tr><td className={cell} colSpan={onRemove ? 7 : 6}>There are no payments in this batch.</td></tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={spanBeforeAmount} className={`${cell} text-right font-normal`}>
                Subtotal checks ({checksText(payments)})
              </th>
              <td className={`${cell} text-right tabular-nums`}>{formatCents(summary.checkCents)}</td>
              {onRemove && <td className={`${cell} print:hidden`} />}
            </tr>
            <tr>
              <th scope="row" colSpan={spanBeforeAmount} className={`${cell} text-right font-normal`}>
                Subtotal cash ({countOf(summary.cashCount, 'amount', 'amounts')})
              </th>
              <td className={`${cell} text-right tabular-nums`}>{formatCents(summary.cashCents)}</td>
              {onRemove && <td className={`${cell} print:hidden`} />}
            </tr>
            <tr>
              <th scope="row" colSpan={spanBeforeAmount} className="px-2 py-2 border-b-2 border-black text-right text-base font-bold text-black">
                Total to deposit ({countOf(payments.length, 'line', 'lines')})
              </th>
              <td className="px-2 py-2 border-b-2 border-black text-right text-base font-bold tabular-nums text-black">{formatCents(summary.totalCents)}</td>
              {onRemove && <td className="border-b-2 border-black print:hidden" />}
            </tr>
          </tfoot>
        </table>
      </div>

      {reconciled && (
        <section className="print-keep mt-5 border-2 border-black rounded px-4 py-3" aria-labelledby="deposit-bank-heading">
          <h3 id="deposit-bank-heading" className="text-base font-bold">Bank deposit</h3>
          <dl className="mt-1 text-sm grid grid-cols-1 sm:grid-cols-[auto_1fr] print:grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="font-semibold">Deposit date</dt>
            <dd>{formatDate(batch.depositDate) || 'Not recorded'}</dd>
            <dt className="font-semibold">Amount on the deposit slip</dt>
            <dd className="tabular-nums">{batch.depositAmountCents === undefined ? 'Not recorded' : formatCents(batch.depositAmountCents)}</dd>
            <dt className="font-semibold">Compared with the batch total</dt>
            <dd className="font-semibold">{summary.varianceCents === undefined ? 'Not recorded' : varianceWords(summary.varianceCents)}</dd>
            <dt className="font-semibold">Reconciled by</dt>
            <dd>
              {batch.reconciledBy || 'Name not recorded'}
              {batch.reconciledAt !== undefined && ` on ${dateTime(batch.reconciledAt)}`}
            </dd>
            {batch.reconcileNotes && (
              <>
                <dt className="font-semibold">Treasurer's note</dt>
                <dd className="whitespace-pre-wrap break-words">{batch.reconcileNotes}</dd>
              </>
            )}
          </dl>
        </section>
      )}

      <section className="print-keep mt-6 text-sm" aria-label="Sign-off">
        <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-10 gap-y-5">
          <div className="space-y-2">
            <WriteLine label="Counted by" />
            <WriteLine label="Signature" />
            <WriteLine label="Date" />
          </div>
          <div className="space-y-2">
            <WriteLine label="Deposited by" />
            <WriteLine label="Signature" />
            <WriteLine label="Date" />
          </div>
        </div>
        <p className="mt-4">Please check each check and the cash against this list, and the total, before depositing.</p>
      </section>
    </article>
  );
}
