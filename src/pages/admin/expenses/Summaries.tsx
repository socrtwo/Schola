/** Income against expenses per offering, and presenter totals per calendar year. */
import { useMemo, useState } from 'react';
import { offeringFinances, presenterYearTotals, reportingThresholdCents, yearOf } from '../../../core/ledger';
import type { Enrollment, Expense, Offering, Payment, Presenter, Term } from '../../../core/model';
import { formatCents } from '../../../core/money';
import { localISODate } from '../../../core/text';
import { EmptyState, Notice, SelectField } from '../../../ui';

export function OfferingSummary({ offerings, enrollments, payments, expenses, terms, defaultTermId }: {
  offerings: readonly Offering[]; enrollments: readonly Enrollment[]; payments: readonly Payment[];
  expenses: readonly Expense[]; terms: readonly Term[]; defaultTermId: string;
}) {
  const [termId, setTermId] = useState(defaultTermId);
  const list = useMemo(
    () => offerings.filter(o => !termId || (termId === 'none' ? o.termId === null : o.termId === termId))
      .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })),
    [offerings, termId],
  );
  const fin = useMemo(() => offeringFinances(list.map(o => o.id), enrollments, payments, expenses), [list, enrollments, payments, expenses]);
  const rows = list.map(o => ({ o, f: fin.get(o.id)! }));
  const sum = (k: 'incomeCents' | 'expensesCents' | 'netCents' | 'enrollmentFeesCents' | 'directPaymentsCents') => rows.reduce((s, r) => s + r.f[k], 0);

  return (
    <div className="space-y-4">
      <div className="max-w-sm">
        <SelectField label="Term" value={termId} onChange={e => setTermId(e.target.value)}>
          <option value="">All terms</option>
          {terms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          <option value="none">Not in a term</option>
        </SelectField>
      </div>
      <p className="text-base text-gray-800 max-w-3xl">
        Income is what registrants were charged for their places in each offering (one registration payment often covers
        several offerings), plus door money recorded for the offering. Expenses include those not yet paid.
      </p>
      {rows.length === 0 ? (
        <EmptyState title="No offerings">There are no offerings for this term.</EmptyState>
      ) : (
        <div className="card p-0 overflow-x-auto">
          <table className="w-full min-w-[44rem]">
            <caption className="sr-only">Income and expenses by offering</caption>
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="table-header">Offering</th>
                <th scope="col" className="table-header text-right">Enrolled</th>
                <th scope="col" className="table-header text-right">Fees charged</th>
                <th scope="col" className="table-header text-right">Door and other</th>
                <th scope="col" className="table-header text-right">Expenses</th>
                <th scope="col" className="table-header text-right">Net</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {rows.map(({ o, f }) => (
                <tr key={o.id}>
                  <th scope="row" className="table-cell text-base text-left font-normal">{o.number} {o.title}</th>
                  <td className="table-cell text-base text-right tabular-nums">{f.enrolledCount}</td>
                  <td className="table-cell text-base text-right tabular-nums">{formatCents(f.enrollmentFeesCents)}</td>
                  <td className="table-cell text-base text-right tabular-nums">{formatCents(f.directPaymentsCents)}</td>
                  <td className="table-cell text-base text-right tabular-nums">{formatCents(f.expensesCents)}</td>
                  <td className={`table-cell text-base text-right tabular-nums font-semibold ${f.netCents < 0 ? 'text-red-800' : ''}`}>{formatCents(f.netCents)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-gray-400">
              <tr>
                <th scope="row" className="table-cell text-base text-left">Total</th>
                <td className="table-cell text-base" />
                <td className="table-cell text-base text-right tabular-nums font-semibold">{formatCents(sum('enrollmentFeesCents'))}</td>
                <td className="table-cell text-base text-right tabular-nums font-semibold">{formatCents(sum('directPaymentsCents'))}</td>
                <td className="table-cell text-base text-right tabular-nums font-semibold">{formatCents(sum('expensesCents'))}</td>
                <td className="table-cell text-base text-right tabular-nums font-bold">{formatCents(sum('netCents'))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

export function PresenterTotals({ expenses, presenters }: { expenses: readonly Expense[]; presenters: readonly Presenter[] }) {
  const thisYear = yearOf(localISODate());
  const years = useMemo(() => {
    const set = new Set<number>([thisYear]);
    for (const e of expenses) if (e.paidOn && e.presenterId) set.add(yearOf(e.paidOn));
    return [...set].filter(Number.isFinite).sort((a, b) => b - a);
  }, [expenses, thisYear]);
  const [year, setYear] = useState(thisYear);
  const rows = useMemo(() => presenterYearTotals(expenses, presenters).filter(r => r.year === year), [expenses, presenters, year]);
  const threshold = reportingThresholdCents(year);

  return (
    <div className="space-y-4">
      <div className="max-w-sm">
        <SelectField label="Calendar year" value={String(year)} onChange={e => setYear(Number(e.target.value))}>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </SelectField>
      </div>
      <Notice tone="info" title="About the reporting threshold (information, not tax advice)">
        Payments to a presenter of {formatCents(threshold)} or more in one calendar year may need to be reported to the IRS on
        Form 1099-NEC, which needs a W-9 from the presenter. For payments made in 2026 and later the threshold is $2,000
        (it may be adjusted for inflation in later years); before 2026 it was $600. Please confirm the current rule with your treasurer.
      </Notice>
      {rows.length === 0 ? (
        <EmptyState title={`No presenter payments in ${year}`}>Presenter fees with a paid date in {year} appear here.</EmptyState>
      ) : (
        <div className="card p-0 overflow-x-auto">
          <table className="w-full min-w-[40rem]">
            <caption className="sr-only">Presenter payments in {year}</caption>
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="table-header">Presenter</th>
                <th scope="col" className="table-header text-right">Paid in {year}</th>
                <th scope="col" className="table-header text-right">Payments</th>
                <th scope="col" className="table-header">W-9 on file</th>
                <th scope="col" className="table-header">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {rows.map(r => (
                <tr key={r.presenterId} className={r.atOrOverThreshold && !r.taxFormOnFile ? 'bg-amber-50' : undefined}>
                  <th scope="row" className="table-cell text-base text-left font-normal">{r.presenterName}</th>
                  <td className="table-cell text-base text-right tabular-nums">{formatCents(r.totalCents)}</td>
                  <td className="table-cell text-base text-right tabular-nums">{r.count}</td>
                  <td className="table-cell text-base">{r.taxFormOnFile ? 'Yes' : 'No'}</td>
                  <td className="table-cell text-base">
                    {r.atOrOverThreshold
                      ? r.taxFormOnFile ? `At or over ${formatCents(r.thresholdCents)}: may need a 1099-NEC` : `At or over ${formatCents(r.thresholdCents)} and no W-9 on file: ask for one`
                      : `Under ${formatCents(r.thresholdCents)}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-base text-gray-700">“W-9 on file” is kept on each presenter's record (Presenters screen).</p>
    </div>
  );
}
