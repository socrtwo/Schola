import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Receipt } from 'lucide-react';
import { centsToDecimal, sumCents } from '../../domain/money';
import type { Cell } from '../../io/csv';
import { ledgerTotals, revenueByCourse } from '../../reports/finance';
import { EmptyState } from '../../ui';
import {
  ClassCell, ExportButton, LINK, Money, NotApplicable, otherCategoriesCents, PrintButton, ReportHeading, ROW_HEAD,
  TableCard, TD_NUM, TH, TH_NUM, TOTAL_ROW, useCsvExport, type MoneyReportProps,
} from './shared';

export function RevenueTab({ db, orgName, demoData, top, range, rangeLabel, rangeSlug, onShowAllDates }: MoneyReportProps) {
  const exportCsv = useCsvExport();
  const report = revenueByCourse(db, range);
  const entriesInDates = ledgerTotals(db, range);
  const entries = entriesInDates.count + entriesInDates.voidedCount;

  // Enrollment, fees charged and fees outstanding describe the classes as they
  // stand today. When dates are chosen, the report for those dates would count
  // only the fees received inside them, so these three columns always come
  // from the all-dates report.
  const today = range ? revenueByCourse(db) : report;
  const todayByCourse = new Map(today.rows.map(r => [r.course.id, r]));

  const rows = report.rows.map(r => {
    const now = todayByCourse.get(r.course.id) ?? r;
    return {
      course: r.course,
      enrolled: now.enrolled,
      feesChargedCents: now.feesChargedCents,
      feesOutstandingCents: now.feesOutstandingCents,
      courseFeesCents: r.byCategory['Course Fee'],
      doorCents: r.byCategory.Door,
      materialsCents: r.byCategory.Materials,
      donationsCents: r.byCategory.Donation,
      otherCents: otherCategoriesCents(r.byCategory),
      totalCents: r.totalCents,
    };
  });
  const loose = {
    courseFeesCents: report.unattributed['Course Fee'],
    doorCents: report.unattributed.Door,
    materialsCents: report.unattributed.Materials,
    donationsCents: report.unattributed.Donation,
    otherCents: otherCategoriesCents(report.unattributed),
    totalCents: report.unattributedCents,
  };
  // The totals line adds up the lines above it: every class, then the money not tied to a class.
  const moneyLines = [...rows, loose];
  const total = {
    enrolled: rows.reduce((n, r) => n + r.enrolled, 0),
    feesChargedCents: sumCents(rows.map(r => r.feesChargedCents)),
    feesOutstandingCents: sumCents(rows.map(r => r.feesOutstandingCents)),
    courseFeesCents: sumCents(moneyLines.map(r => r.courseFeesCents)),
    doorCents: sumCents(moneyLines.map(r => r.doorCents)),
    materialsCents: sumCents(moneyLines.map(r => r.materialsCents)),
    donationsCents: sumCents(moneyLines.map(r => r.donationsCents)),
    otherCents: sumCents(moneyLines.map(r => r.otherCents)),
    /** Worked out by the report itself: every class plus the money not tied to a class. */
    totalCents: report.totalCents,
  };

  const heading = (actions?: ReactNode) => (
    <ReportHeading title="Revenue by class" covers={rangeLabel} orgName={orgName} demoData={demoData} actions={actions} />
  );

  if (rows.length === 0 && db.payments.length === 0) {
    return (
      <div className="space-y-5">
        {heading()}
        {top}
        <EmptyState icon={<Receipt className="w-10 h-10" />} title="No classes or payments yet"
          action={<Link to="/offerings" className="btn-primary">Add a class</Link>}>
          Once classes are set up on Offerings and payments are recorded on the Payments Ledger, this report shows
          what each class has brought in.
        </EmptyState>
      </div>
    );
  }
  if (range && entries === 0) {
    return (
      <div className="space-y-5">
        {heading()}
        {top}
        <EmptyState icon={<Receipt className="w-10 h-10" />} title="No ledger entries in these dates"
          action={<button type="button" className="btn-primary" onClick={onShowAllDates}>Show all dates</button>}>
          Nothing was recorded in the dates chosen ({rangeLabel}). Choose other dates, or show all dates.
        </EmptyState>
      </div>
    );
  }

  const exportRows = (): Cell[][] => [
    ['Class code', 'Class', 'Status', 'Enrolled', 'Fees charged', 'Course fees received', 'Fees outstanding',
      'Door money', 'Materials', 'Donations', 'Other', 'Total'],
    ...rows.map(r => [
      r.course.code, r.course.title, r.course.archived ? 'Archived' : 'Active', r.enrolled,
      centsToDecimal(r.feesChargedCents), centsToDecimal(r.courseFeesCents), centsToDecimal(r.feesOutstandingCents),
      centsToDecimal(r.doorCents), centsToDecimal(r.materialsCents), centsToDecimal(r.donationsCents),
      centsToDecimal(r.otherCents), centsToDecimal(r.totalCents),
    ]),
    ['', 'Not tied to a class', '', '', '', centsToDecimal(loose.courseFeesCents), '',
      centsToDecimal(loose.doorCents), centsToDecimal(loose.materialsCents), centsToDecimal(loose.donationsCents),
      centsToDecimal(loose.otherCents), centsToDecimal(loose.totalCents)],
    ['', 'Total', '', total.enrolled,
      centsToDecimal(total.feesChargedCents), centsToDecimal(total.courseFeesCents), centsToDecimal(total.feesOutstandingCents),
      centsToDecimal(total.doorCents), centsToDecimal(total.materialsCents), centsToDecimal(total.donationsCents),
      centsToDecimal(total.otherCents), centsToDecimal(total.totalCents)],
  ];

  return (
    <div className="space-y-5">
      {heading(
        <>
          <ExportButton onClick={() => exportCsv(`revenue-by-class_${rangeSlug}.csv`, exportRows())} />
          <PrintButton />
        </>,
      )}
      {top}

      <TableCard title="What each class has brought in"
        description={<>
          Money is counted for the class recorded on each ledger entry. &ldquo;Other&rdquo; is memberships, fees and
          anything else recorded against a class. The last line equals the ledger total.
        </>}>
        <table className="w-full text-sm">
          <caption className="sr-only">Revenue by class, {rangeLabel}</caption>
          <thead className="bg-gray-50 border-b border-gray-200 print:bg-white">
            <tr>
              <th scope="col" className={TH}>Class</th>
              <th scope="col" className={TH_NUM}>Enrolled</th>
              <th scope="col" className={TH_NUM}>Fees charged</th>
              <th scope="col" className={TH_NUM}>Course fees received</th>
              <th scope="col" className={TH_NUM}>Fees outstanding</th>
              <th scope="col" className={TH_NUM}>Door money</th>
              <th scope="col" className={TH_NUM}>Materials</th>
              <th scope="col" className={TH_NUM}>Donations</th>
              <th scope="col" className={TH_NUM}>Other</th>
              <th scope="col" className={TH_NUM}>Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map(r => (
              <tr key={r.course.id}>
                <th scope="row" className={`${ROW_HEAD} min-w-[12rem]`}><ClassCell course={r.course} /></th>
                <td className={TD_NUM}>{r.enrolled}</td>
                <td className={TD_NUM}><Money cents={r.feesChargedCents} /></td>
                <td className={TD_NUM}><Money cents={r.courseFeesCents} /></td>
                <td className={TD_NUM}><Money cents={r.feesOutstandingCents} /></td>
                <td className={TD_NUM}><Money cents={r.doorCents} /></td>
                <td className={TD_NUM}><Money cents={r.materialsCents} /></td>
                <td className={TD_NUM}><Money cents={r.donationsCents} /></td>
                <td className={TD_NUM}><Money cents={r.otherCents} /></td>
                <td className={`${TD_NUM} font-semibold`}><Money cents={r.totalCents} /></td>
              </tr>
            ))}
            <tr>
              <th scope="row" className={`${ROW_HEAD} min-w-[12rem]`}>
                <span className="font-medium">Not tied to a class</span>
                <span className="block text-sm text-gray-700 print:text-black">
                  Memberships, general donations and credit on account
                </span>
              </th>
              <td className={TD_NUM}><NotApplicable /></td>
              <td className={TD_NUM}><NotApplicable /></td>
              <td className={TD_NUM}><Money cents={loose.courseFeesCents} /></td>
              <td className={TD_NUM}><NotApplicable /></td>
              <td className={TD_NUM}><Money cents={loose.doorCents} /></td>
              <td className={TD_NUM}><Money cents={loose.materialsCents} /></td>
              <td className={TD_NUM}><Money cents={loose.donationsCents} /></td>
              <td className={TD_NUM}><Money cents={loose.otherCents} /></td>
              <td className={`${TD_NUM} font-semibold`}><Money cents={loose.totalCents} /></td>
            </tr>
          </tbody>
          <tfoot>
            <tr className={TOTAL_ROW}>
              <th scope="row" className={`${ROW_HEAD} font-semibold`}>Total</th>
              <td className={TD_NUM}>{total.enrolled}</td>
              <td className={TD_NUM}><Money cents={total.feesChargedCents} /></td>
              <td className={TD_NUM}><Money cents={total.courseFeesCents} /></td>
              <td className={TD_NUM}><Money cents={total.feesOutstandingCents} /></td>
              <td className={TD_NUM}><Money cents={total.doorCents} /></td>
              <td className={TD_NUM}><Money cents={total.materialsCents} /></td>
              <td className={TD_NUM}><Money cents={total.donationsCents} /></td>
              <td className={TD_NUM}><Money cents={total.otherCents} /></td>
              <td className={TD_NUM}><Money cents={total.totalCents} /></td>
            </tr>
          </tfoot>
        </table>
      </TableCard>

      <div className="text-base text-gray-800 space-y-1 print:text-black">
        <p>
          <strong>Enrolled</strong>, <strong>fees charged</strong> and <strong>fees outstanding</strong> describe each
          class as it stands today{range ? '; the money columns cover only the dates chosen' : ''}. Fees outstanding
          compares a class&rsquo;s fees with the course-fee money recorded for that class.
        </p>
        <p>
          To see what each person owes, open the{' '}
          <Link to="/reports?tab=balances" className={`${LINK} print:no-underline`}>Balances</Link>{' '}report.
        </p>
      </div>
    </div>
  );
}
