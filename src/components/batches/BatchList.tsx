import type { RefObject } from 'react';
import { AlertTriangle, CheckCircle2, CircleDot, FolderOpen, Layers } from 'lucide-react';
import { formatCents } from '../../domain/money';
import { formatDate } from '../../domain/text';
import type { CheckBatch, Db } from '../../domain/types';
import { batchSummary, sortedBatches } from '../../store/batches';
import { checksText, countOf, dateTime, statusWord, varianceWords, wasReopened } from './format';

interface Props {
  db: Db;
  onOpen: (batch: CheckBatch) => void;
  /** Focused when the person comes back from a batch. */
  headingRef: RefObject<HTMLHeadingElement>;
}

/** Status in words with an icon, never by colour alone. */
export function StatusBadge({ batch }: { batch: CheckBatch }) {
  const reconciled = batch.status === 'reconciled';
  const Icon = reconciled ? CheckCircle2 : CircleDot;
  return (
    <span className={`badge text-sm gap-1.5 border ${reconciled ? 'bg-green-100 text-green-950 border-green-600' : 'bg-amber-100 text-amber-950 border-amber-500'}`}>
      <Icon className="w-4 h-4" aria-hidden="true" />{statusWord(batch)}
    </span>
  );
}

/** Every deposit batch, newest first, with its totals from the ledger. */
export default function BatchList({ db, onOpen, headingRef }: Props) {
  const batches = sortedBatches(db);
  return (
    <section className="card" aria-labelledby="batch-list-heading">
      <h2 id="batch-list-heading" ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-gray-900 flex items-center gap-2 outline-none">
        <Layers className="w-6 h-6 text-blue-800" aria-hidden="true" />
        Deposit batches
      </h2>
      {batches.length === 0 ? (
        <p className="text-base text-gray-800 mt-2">
          No batch has been made yet. When checks or cash are waiting above, tick them and press “Create batch”.
          Each batch stays listed here, so the treasurer can open it, print its report and record the bank deposit.
        </p>
      ) : (
        <div className="overflow-x-auto mt-3 -mx-2">
          <table className="w-full min-w-[46rem]">
            <caption className="sr-only">Deposit batches, newest first</caption>
            <thead className="bg-gray-50">
              <tr>
                <th scope="col" className="table-header">Batch</th>
                <th scope="col" className="table-header">Prepared</th>
                <th scope="col" className="table-header">Payments</th>
                <th scope="col" className="table-header text-right">Total</th>
                <th scope="col" className="table-header">Status</th>
                <th scope="col" className="table-header">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {batches.map(b => {
                const s = batchSummary(db, b);
                const prepared = dateTime(b.preparedAt);
                const differs = b.status === 'reconciled' && s.varianceCents !== undefined && s.varianceCents !== 0;
                return (
                  <tr key={b.id}>
                    <th scope="row" className="table-cell text-left font-semibold break-words max-w-[16rem]">{b.label}</th>
                    <td className="table-cell">
                      {b.preparedBy || 'Name not recorded'}
                      <span className="block text-sm text-gray-800">{prepared}</span>
                    </td>
                    <td className="table-cell">
                      {countOf(s.payments.length, 'line', 'lines')}
                      <span className="block text-sm text-gray-800">
                        {checksText(s.payments)}, {countOf(s.cashCount, 'cash amount', 'cash amounts')}
                      </span>
                    </td>
                    <td className="table-cell text-right tabular-nums font-semibold">{formatCents(s.totalCents)}</td>
                    <td className="table-cell">
                      <StatusBadge batch={b} />
                      {b.status === 'reconciled' && s.varianceCents !== undefined && (
                        <span className={`flex items-start gap-1 text-sm mt-1 ${differs ? 'font-semibold text-amber-900' : 'text-gray-800'}`}>
                          {differs && <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />}
                          <span>
                            Deposited {formatDate(b.depositDate)}, {b.depositAmountCents === undefined ? '' : `${formatCents(b.depositAmountCents)}: `}
                            {varianceWords(s.varianceCents).toLowerCase()}
                          </span>
                        </span>
                      )}
                      {wasReopened(b) && (
                        <span className="block text-sm text-gray-800 mt-1">Reopened: the bank deposit has to be recorded again</span>
                      )}
                      {s.missingPaymentIds.length > 0 && (
                        <span className="flex items-start gap-1 text-sm font-semibold text-amber-900 mt-1">
                          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                          Needs attention: {countOf(s.missingPaymentIds.length, 'line is', 'lines are')} not on the ledger
                        </span>
                      )}
                    </td>
                    <td className="table-cell">
                      <button type="button" className="btn-secondary" onClick={() => onOpen(b)} aria-label={`Open ${b.label}, prepared ${prepared}`}>
                        <FolderOpen className="w-5 h-5" aria-hidden="true" />Open
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
