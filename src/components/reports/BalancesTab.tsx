import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Scale } from 'lucide-react';
import { formatCents, formatPrice, sumCents } from '../../domain/money';
import { balancesCsv } from '../../io/exports';
import { balanceTotals, studentBalances } from '../../reports/finance';
import { EmptyState, Notice, Stat } from '../../ui';
import {
  asOfFileSlug, ClassCell, ExportButton, LINK, Money, PersonCell, PrintButton, ReportHeading, ROW_HEAD, TableCard,
  TD, TD_NUM, TH, TH_NUM, todayLabel, TOTAL_ROW, useCsvExport, type ReportProps,
} from './shared';

type Filter = 'all' | 'owes' | 'credit';

const FILTER_WORDS: Record<Filter, string> = {
  all: 'Everyone',
  owes: 'People who owe money',
  credit: 'People who have a credit',
};

export function BalancesTab({ db, orgName, demoData, top }: ReportProps) {
  const exportCsv = useCsvExport();
  const [filter, setFilter] = useState<Filter>('all');
  const rows = studentBalances(db);
  const totals = balanceTotals(db);

  const owing = rows.filter(r => r.balanceCents > 0);
  const inCredit = rows.filter(r => r.creditCents > 0);
  const visible = filter === 'owes' ? owing : filter === 'credit' ? inCredit : rows;
  const counts: Record<Filter, number> = { all: rows.length, owes: owing.length, credit: inCredit.length };

  const covers = `As of now (${todayLabel()})${filter === 'all' ? '' : ` · ${FILTER_WORDS[filter]} only`}`;

  if (rows.length === 0) {
    return (
      <div className="space-y-5">
        <ReportHeading title="Balances" covers={`As of now (${todayLabel()})`} orgName={orgName} demoData={demoData} />
        {top}
        <EmptyState icon={<Scale className="w-10 h-10" />} title="Nobody has a balance yet"
          action={<Link to="/register?mode=paper" className="btn-primary">Register someone</Link>}>
          A person appears here once they are enrolled in a class or have paid a course fee. Their balance is the fees
          for their classes less the course fees they have paid.
        </EmptyState>
        {totals.unlinkedCourseFeeCents !== 0 && <UnlinkedMoney cents={totals.unlinkedCourseFeeCents} />}
      </div>
    );
  }

  const onExport = () => {
    // The ready-made builder lists everyone; keep the lines for the people on screen (the first column is the person's id).
    const all = balancesCsv(db);
    const shown = new Set(visible.map(r => r.student.id));
    const who = filter === 'all' ? 'everyone' : filter === 'owes' ? 'owes-money' : 'has-credit';
    exportCsv(`balances_${who}_${asOfFileSlug()}.csv`,
      [all[0], ...all.slice(1).filter(line => shown.has(String(line[0])))]);
  };

  return (
    <div className="space-y-5">
      <ReportHeading title="Balances" covers={covers} orgName={orgName} demoData={demoData}
        actions={<><ExportButton onClick={onExport} /><PrintButton /></>} />
      {top}

      <p className="text-base text-gray-800 max-w-3xl print:text-black">
        Balances are always as of now; they do not follow the dates chosen on the other reports. Only course-fee
        payments reduce a balance: donations and memberships do not pay for a class.
      </p>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-4">
        <Stat label="Fees charged" value={formatCents(totals.feesCents)} hint="For the classes people are enrolled in now" />
        <Stat label="Course fees paid" value={formatCents(totals.paidCents)} hint="By the people listed below" />
        <Stat label="Still owed" value={formatCents(totals.outstandingCents)}
          hint={`${owing.length} ${owing.length === 1 ? 'person owes' : 'people owe'} money`} />
        <Stat label="Credit on account" value={formatCents(totals.creditCents)}
          hint={`${inCredit.length} ${inCredit.length === 1 ? 'person has' : 'people have'} paid more than their fees`} />
      </div>

      <UnlinkedMoney cents={totals.unlinkedCourseFeeCents} />

      <fieldset className="print:hidden">
        <legend className="field-label">Show</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          {(['all', 'owes', 'credit'] as const).map(f => (
            <label key={f} className="inline-flex items-center gap-2 min-h-[44px] text-base text-gray-900 cursor-pointer">
              <input type="radio" name="balance-filter" className="h-5 w-5 accent-blue-700" checked={filter === f}
                onChange={() => setFilter(f)} />
              {f === 'all' ? 'Everyone' : f === 'owes' ? 'Owes money' : 'Has a credit'} ({counts[f]})
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-base text-gray-800 print:hidden" aria-live="polite">
        Showing {visible.length} of {rows.length} {rows.length === 1 ? 'person' : 'people'}.
      </p>

      <TableCard title={FILTER_WORDS[filter]}
        description="One line for each person in the directory, even when two people share a name. People who paid a course fee but are not enrolled are listed too.">
        {visible.length === 0 ? (
          <p className="px-4 md:px-6 py-6 text-base text-gray-800">
            {filter === 'owes' ? 'Nobody owes money. Every fee has been paid.' : 'Nobody has a credit on account.'}
          </p>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">Balance for each person: {FILTER_WORDS[filter]}, as of now</caption>
            <thead className="bg-gray-50 border-b border-gray-200 print:bg-white">
              <tr>
                <th scope="col" className={TH}>Person</th>
                <th scope="col" className={TH}>Classes</th>
                <th scope="col" className={TH_NUM}>Fees</th>
                <th scope="col" className={TH_NUM}>Paid</th>
                <th scope="col" className={TH_NUM}>Balance due</th>
                <th scope="col" className={TH_NUM}>Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {visible.map(r => (
                <tr key={r.student.id} className="align-top">
                  <th scope="row" className={`${ROW_HEAD} min-w-[12rem]`}><PersonCell student={r.student} /></th>
                  <td className={`${TD} min-w-[14rem]`}>
                    {r.courses.length === 0 ? 'Not enrolled in a class' : (
                      <ul className="space-y-0.5">
                        {r.courses.map((c, i) => (
                          <li key={`${c.course.id}-${i}`}>
                            <ClassCell course={c.course} /> <span className="whitespace-nowrap">({formatPrice(c.feeCents)})</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className={TD_NUM}><Money cents={r.feesCents} /></td>
                  <td className={TD_NUM}><Money cents={r.paidCents} /></td>
                  <td className={`${TD_NUM} ${r.balanceCents > 0 ? 'font-bold' : ''}`}><Money cents={r.balanceCents} /></td>
                  <td className={`${TD_NUM} ${r.creditCents > 0 ? 'font-bold' : ''}`}><Money cents={r.creditCents} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={TOTAL_ROW}>
                <th scope="row" className={`${ROW_HEAD} font-semibold`} colSpan={2}>
                  Total for the {visible.length} {visible.length === 1 ? 'person' : 'people'} shown
                </th>
                <td className={TD_NUM}><Money cents={sumCents(visible.map(r => r.feesCents))} /></td>
                <td className={TD_NUM}><Money cents={sumCents(visible.map(r => r.paidCents))} /></td>
                <td className={TD_NUM}><Money cents={sumCents(visible.map(r => r.balanceCents))} /></td>
                <td className={TD_NUM}><Money cents={sumCents(visible.map(r => r.creditCents))} /></td>
              </tr>
            </tfoot>
          </table>
        )}
      </TableCard>
    </div>
  );
}

/** Course-fee money on the ledger that has not reduced anyone's balance because nobody is linked to it. */
function UnlinkedMoney({ cents }: { cents: number }) {
  if (cents === 0) {
    return (
      <p className="text-base text-gray-800 print:text-black">
        Course-fee money not linked to a person: <strong className="tabular-nums">{formatCents(0)}</strong>. Every
        course-fee payment on the ledger is linked to someone in the directory.
      </p>
    );
  }
  return (
    <Notice tone="warning" title={`Course-fee money not linked to a person: ${formatCents(cents)}`}
      action={<Link to="/transactions" className={`${LINK} inline-flex items-center min-h-[44px] print:hidden`}>Open the Payments Ledger to link these payments</Link>}>
      This money is on the ledger but is not linked to anyone in the directory, so it has not reduced anyone&rsquo;s
      balance. On the Payments Ledger, open each of these payments and choose the person who paid.
    </Notice>
  );
}
