import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Ban, ClipboardCheck, Coins, Hash, PiggyBank, Receipt, Scale, Undo2 } from 'lucide-react';
import { centsToDecimal, formatCents, sumCents } from '../../domain/money';
import type { Cents } from '../../domain/types';
import type { Cell } from '../../io/csv';
import { attendanceByCourse } from '../../reports/attendance';
import { balanceTotals, ledgerTotals, revenueByMonth } from '../../reports/finance';
import { EmptyState, Stat } from '../../ui';
import { MIN_BARS, MoneyBarChart, type MoneyBar } from './charts';
import {
  categoryKeys, ExportButton, LINK, methodKeys, Money, monthLabel, PrintButton, ReportHeading, ROW_HEAD, TableCard,
  TD_NUM, TH, TH_NUM, todayLabel, TOTAL_ROW, useCsvExport, type MoneyReportProps,
} from './shared';

const STAT_LINK = `${LINK} inline-flex items-center min-h-[44px] print:hidden`;

/** Spoken in place of the month chart. Lists every bar when there are only a few. */
function monthChartSummary(bars: MoneyBar[], totalCents: number): string {
  const tail = `Total ${formatCents(totalCents)}. The same figures are in the table that follows.`;
  if (bars.length <= 6) {
    return `Bar chart of money recorded each month. ${bars.map(b => `${b.label}: ${formatCents(b.cents)}`).join('; ')}. ${tail}`;
  }
  const highest = bars.reduce((best, b) => (b.cents > best.cents ? b : best), bars[0]);
  return `Bar chart of money recorded in each of ${bars.length} months, from ${bars[0].label} to ${bars[bars.length - 1].label}. `
    + `The highest month is ${highest.label} with ${formatCents(highest.cents)}. ${tail}`;
}

export function OverviewTab({ db, orgName, demoData, top, range, rangeLabel, rangeSlug, onShowAllDates }: MoneyReportProps) {
  const exportCsv = useCsvExport();
  const totals = ledgerTotals(db, range);
  const months = revenueByMonth(db, range);
  const entries = totals.count + totals.voidedCount;

  const byCategory: Record<string, Cents> = totals.byCategory;
  const byMethod: Record<string, Cents> = totals.byMethod;
  const categories = categoryKeys(byCategory).map(name => ({ name, cents: byCategory[name] ?? 0 }));
  const methods = methodKeys(byMethod).map(name => ({ name, cents: byMethod[name] ?? 0 }));
  const categoryTotal = sumCents(categories.map(c => c.cents));
  const methodTotal = sumCents(methods.map(m => m.cents));
  const monthTotal = sumCents(months.map(m => m.totalCents));

  const heading = (actions?: ReactNode) => (
    <ReportHeading title="Overview of money on the ledger" covers={rangeLabel} orgName={orgName} demoData={demoData}
      actions={actions} />
  );

  if (entries === 0) {
    return (
      <div className="space-y-5">
        {heading()}
        {top}
        {db.payments.length === 0 ? (
          <EmptyState icon={<Receipt className="w-10 h-10" />} title="No payments recorded yet"
            action={<Link to="/transactions" className="btn-primary">Record a payment</Link>}>
            Money appears here as soon as a payment is recorded on the Payments Ledger, a registration arrives with
            money, or door money is saved with attendance.
          </EmptyState>
        ) : (
          <EmptyState icon={<Receipt className="w-10 h-10" />} title="No ledger entries in these dates"
            action={<button type="button" className="btn-primary" onClick={onShowAllDates}>Show all dates</button>}>
            Nothing was recorded in the dates chosen ({rangeLabel}). Choose other dates, or show all dates.
          </EmptyState>
        )}
      </div>
    );
  }

  // Balances and attendance are always "as of now": they are shown apart from the dated figures and say so.
  const balances = balanceTotals(db);
  const attendance = attendanceByCourse(db);
  const sessions = attendance.reduce((n, r) => n + r.sessions, 0);
  const enrolledPresent = attendance.reduce((n, r) => n + r.presentTotal, 0);
  const walkIns = attendance.reduce((n, r) => n + r.doorCount, 0);
  const today = todayLabel();

  const exportRows = (): Cell[][] => [
    ['Report', 'Overview of money on the ledger'],
    ['Dates', rangeLabel],
    [],
    ['Summary', 'Value'],
    ['Ledger total', centsToDecimal(totals.totalCents)],
    ['Received before refunds', centsToDecimal(totals.receivedCents)],
    ['Refunded', centsToDecimal(totals.refundedCents)],
    ['Entries counted', totals.count],
    ['Voided entries', totals.voidedCount],
    [],
    ['Category', 'Amount'],
    ...categories.map(c => [c.name, centsToDecimal(c.cents)]),
    ['Total', centsToDecimal(categoryTotal)],
    [],
    ['Payment method', 'Amount'],
    ...methods.map(m => [m.name, centsToDecimal(m.cents)]),
    ['Total', centsToDecimal(methodTotal)],
    [],
    ['Month', 'Amount'],
    ...months.map(m => [monthLabel(m.month), centsToDecimal(m.totalCents)]),
    ['Total', centsToDecimal(monthTotal)],
    [],
    ['As of today (not limited to the dates above)', today],
    ['Fees still owed', centsToDecimal(balances.outstandingCents)],
    ['Credit on account', centsToDecimal(balances.creditCents)],
    ['Class sessions recorded', sessions],
    ['Enrolled people present', enrolledPresent],
    ['Walk-ins at the door', walkIns],
  ];

  const bars: MoneyBar[] = months.map(m => ({ label: monthLabel(m.month, 'short'), cents: m.totalCents }));
  // One month on its own is a number, not a picture: the table carries it.
  const showMonthChart = bars.length >= MIN_BARS;

  return (
    <div className="space-y-5">
      {heading(
        <>
          <ExportButton onClick={() => exportCsv(`ledger-overview_${rangeSlug}.csv`, exportRows())} />
          <PrintButton />
        </>,
      )}
      {top}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 print:grid-cols-3">
        <Stat label="Ledger total" value={formatCents(totals.totalCents)}
          hint="Money received, with refunds taken off. The Dashboard shows this figure for all dates."
          icon={<Coins className="w-6 h-6" />} />
        <Stat label="Received before refunds" value={formatCents(totals.receivedCents)}
          hint="Every payment in, before any refund" icon={<Receipt className="w-6 h-6" />} />
        <Stat label="Refunded" value={formatCents(totals.refundedCents)} hint="Money paid back"
          icon={<Undo2 className="w-6 h-6" />} />
        <Stat label="Entries counted" value={totals.count} hint="Ledger entries that are not voided"
          icon={<Hash className="w-6 h-6" />} />
        <Stat label="Voided entries" value={totals.voidedCount} hint="Kept on the ledger, counted as $0.00"
          icon={<Ban className="w-6 h-6" />} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2 print:block print:space-y-5">
        <TableCard title="Totals by category" description="Every category on the ledger, including those with nothing recorded.">
          <table className="w-full text-sm">
            <caption className="sr-only">Ledger totals by category, {rangeLabel}</caption>
            <thead className="bg-gray-50 border-b border-gray-200 print:bg-white">
              <tr>
                <th scope="col" className={TH}>Category</th>
                <th scope="col" className={TH_NUM}>Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {categories.map(c => (
                <tr key={c.name}>
                  <th scope="row" className={ROW_HEAD}>{c.name}</th>
                  <td className={TD_NUM}><Money cents={c.cents} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={TOTAL_ROW}>
                <th scope="row" className={`${ROW_HEAD} font-semibold`}>Total</th>
                <td className={TD_NUM}><Money cents={categoryTotal} /></td>
              </tr>
            </tfoot>
          </table>
        </TableCard>

        <TableCard title="Totals by payment method" description="How the money was paid.">
          <table className="w-full text-sm">
            <caption className="sr-only">Ledger totals by payment method, {rangeLabel}</caption>
            <thead className="bg-gray-50 border-b border-gray-200 print:bg-white">
              <tr>
                <th scope="col" className={TH}>Payment method</th>
                <th scope="col" className={TH_NUM}>Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {methods.map(m => (
                <tr key={m.name}>
                  <th scope="row" className={ROW_HEAD}>{m.name}</th>
                  <td className={TD_NUM}><Money cents={m.cents} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={TOTAL_ROW}>
                <th scope="row" className={`${ROW_HEAD} font-semibold`}>Total</th>
                <td className={TD_NUM}><Money cents={methodTotal} /></td>
              </tr>
            </tfoot>
          </table>
        </TableCard>
      </div>

      <TableCard title="Money recorded by month"
        description={showMonthChart
          ? 'Each month’s ledger total (money received less refunds). The chart and the table show the same figures.'
          : 'Each month’s ledger total (money received less refunds).'}>
        {months.length === 0 ? (
          <p className="px-4 md:px-6 py-4 text-base text-gray-800">
            Every entry in these dates is voided, so there is nothing to show by month.
          </p>
        ) : (
          <div className={showMonthChart ? 'grid gap-4 lg:grid-cols-2 lg:items-start print:block' : ''}>
            {showMonthChart && (
              <div className="px-2 pt-4">
                <MoneyBarChart data={bars} seriesName="Money recorded" summary={monthChartSummary(bars, monthTotal)} />
              </div>
            )}
            <table className="w-full text-sm">
              <caption className="sr-only">Ledger total for each month, {rangeLabel}</caption>
              <thead className="bg-gray-50 border-b border-gray-200 print:bg-white">
                <tr>
                  <th scope="col" className={TH}>Month</th>
                  <th scope="col" className={TH_NUM}>Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {months.map(m => (
                  <tr key={m.month}>
                    <th scope="row" className={ROW_HEAD}>{monthLabel(m.month)}</th>
                    <td className={TD_NUM}><Money cents={m.totalCents} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className={TOTAL_ROW}>
                  <th scope="row" className={`${ROW_HEAD} font-semibold`}>Total</th>
                  <td className={TD_NUM}><Money cents={monthTotal} /></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </TableCard>

      <section aria-labelledby="overview-today-heading" className="space-y-3">
        <div>
          <h3 id="overview-today-heading" className="text-lg font-semibold text-gray-900">Balances and attendance today</h3>
          <p className="text-base text-gray-800 max-w-3xl print:text-black">
            As of {today}. These figures are for everything recorded so far; they do not follow the dates chosen
            for the money above.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 print:grid-cols-3">
          <Stat label="Fees still owed" value={formatCents(balances.outstandingCents)} icon={<Scale className="w-6 h-6" />}
            hint={<>Course fees charged and not yet paid<br />
              <Link to="/reports?tab=balances" className={STAT_LINK}>See who owes on Balances</Link></>} />
          <Stat label="Credit on account" value={formatCents(balances.creditCents)} icon={<PiggyBank className="w-6 h-6" />}
            hint="Course fees paid beyond what was charged" />
          <Stat label="Class sessions recorded" value={sessions} icon={<ClipboardCheck className="w-6 h-6" />}
            hint={<>Enrolled people marked present {enrolledPresent} {enrolledPresent === 1 ? 'time' : 'times'};{' '}
              {walkIns} {walkIns === 1 ? 'walk-in' : 'walk-ins'} at the door<br />
              <Link to="/reports?tab=attendance" className={STAT_LINK}>See each class on Attendance</Link></>} />
        </div>
      </section>
    </div>
  );
}
