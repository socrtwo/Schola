import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Gift } from 'lucide-react';
import { formatCents, sumCents } from '../../domain/money';
import { formatDate, fullName, normalizeName } from '../../domain/text';
import type { Payment } from '../../domain/types';
import { paymentsCsv } from '../../io/exports';
import { donations } from '../../reports/finance';
import { studentById } from '../../store/students';
import { DemoBadge, EmptyState, Stat } from '../../ui';
import {
  ExportButton, Money, personDetail, PrintButton, ReportHeading, TableCard, TD, TD_NUM, TH, TH_NUM, TOTAL_ROW,
  useCsvExport, type MoneyReportProps,
} from './shared';

export function DonationsTab({ db, orgName, demoData, top, range, rangeLabel, rangeSlug, onShowAllDates }: MoneyReportProps) {
  const exportCsv = useCsvExport();
  const { rows, totalCents } = donations(db, range);

  const heading = (actions?: ReactNode) => (
    <ReportHeading title="Donations" covers={rangeLabel} orgName={orgName} demoData={demoData} actions={actions} />
  );

  if (rows.length === 0) {
    const anyAtAll = range ? donations(db).rows.length > 0 : false;
    return (
      <div className="space-y-5">
        {heading()}
        {top}
        {anyAtAll ? (
          <EmptyState icon={<Gift className="w-10 h-10" />} title="No donations in these dates"
            action={<button type="button" className="btn-primary" onClick={onShowAllDates}>Show all dates</button>}>
            No donation was recorded in the dates chosen ({rangeLabel}). Choose other dates, or show all dates.
          </EmptyState>
        ) : (
          <EmptyState icon={<Gift className="w-10 h-10" />} title="No donations recorded yet"
            action={<Link to="/transactions" className="btn-primary">Record a donation</Link>}>
            Record a donation on the Payments Ledger with the category &ldquo;Donation&rdquo;. Donations collected
            at a class session are added when attendance is saved.
          </EmptyState>
        )}
      </div>
    );
  }

  // The same donations, split by where they were recorded. The two parts add up to the total.
  const atSessions = rows.filter(p => p.sessionId !== undefined);
  const others = rows.filter(p => p.sessionId === undefined);

  const donor = (p: Payment) => {
    // A donor in the directory is named from their directory record (two people can share a name, so
    // a second detail is shown); otherwise the name written on the payment is all there is.
    const student = studentById(db, p.studentId);
    const written = (p.payerName ?? '').trim();
    const name = student ? fullName(student) : written;
    return (
      <>
        <span className="font-medium">{name || 'Not recorded'}</span>
        {p.demo && <> <DemoBadge /></>}
        {student && <span className="block text-sm text-gray-700 print:text-black">{personDetail(student)}</span>}
        {student && written && normalizeName(written) !== normalizeName(name) && (
          <span className="block text-sm text-gray-700 print:text-black">Name on the payment: {written}</span>
        )}
      </>
    );
  };

  return (
    <div className="space-y-5">
      {heading(
        <>
          <ExportButton onClick={() => exportCsv(`donations_${rangeSlug}.csv`, paymentsCsv(db, rows))} />
          <PrintButton />
        </>,
      )}
      {top}

      <div className="grid gap-4 sm:grid-cols-3 print:grid-cols-3">
        <Stat label="Donations in total" value={formatCents(totalCents)}
          hint={`${rows.length} ${rows.length === 1 ? 'entry' : 'entries'} on the ledger`} />
        <Stat label="Collected at class sessions" value={formatCents(sumCents(atSessions.map(p => p.amountCents)))}
          hint="Saved with attendance on Rosters & Attendance" />
        <Stat label="All other donations" value={formatCents(sumCents(others.map(p => p.amountCents)))}
          hint="Recorded on the Payments Ledger or with a registration" />
      </div>

      <TableCard title="Donations on the ledger"
        description="Newest first. Voided entries are left out. Donations collected at a class session appear as “Session donations”.">
        <table className="w-full text-sm">
          <caption className="sr-only">Donations, {rangeLabel}</caption>
          <thead className="bg-gray-50 border-b border-gray-200 print:bg-white">
            <tr>
              <th scope="col" className={TH}>Date</th>
              <th scope="col" className={TH}>Donor</th>
              <th scope="col" className={TH}>Description</th>
              <th scope="col" className={TH}>Method</th>
              <th scope="col" className={TH_NUM}>Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map(p => (
              <tr key={p.id} className="align-top">
                <td className={`${TD} whitespace-nowrap`}>{formatDate(p.date)}</td>
                <td className={`${TD} min-w-[11rem]`}>{donor(p)}</td>
                <td className={`${TD} min-w-[12rem]`}>{p.description || 'No description'}</td>
                <td className={`${TD} whitespace-nowrap`}>{p.method}{p.method === 'Check' && p.checkNumber ? ` #${p.checkNumber}` : ''}</td>
                <td className={TD_NUM}><Money cents={p.amountCents} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className={TOTAL_ROW}>
              <th scope="row" colSpan={4} className="table-cell text-left font-semibold">
                Total of {rows.length} {rows.length === 1 ? 'donation' : 'donations'}
              </th>
              <td className={TD_NUM}><Money cents={totalCents} /></td>
            </tr>
          </tfoot>
        </table>
      </TableCard>
    </div>
  );
}
