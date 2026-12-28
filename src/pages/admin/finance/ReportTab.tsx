import { useMemo, useState } from 'react';
import { FileCheck2, Printer } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { councilReport, fiscalYearLabel, fiscalYearOf, fiscalYearRange, fundOfExpense, type CouncilReport } from '../../../core/finance';
import type { Expense, FinanceRules, ISODate, Payment } from '../../../core/model';
import { formatCents } from '../../../core/money';
import { useAuth, usePermission, useStore } from '../../../core/react';
import { formatShortDate } from '../../../core/schedule';
import { isISODate, localISODate } from '../../../core/text';
import { Notice, SelectField, TextField, useSave } from '../../../ui';
import type { Cell } from '../reports/csv';
import { ReportFiles } from '../reports/ReportFiles';
import { ExportButton, TableCard, TD, TD_NUM, TH, TH_NUM, useCsvExport } from '../reports/shared';
import { PRINT_DOC_CLASS, PrintStyles, startPrint } from '../rosters/print';
import { expenseLabel, incomeLabel, treasurersDoc } from './reportDoc';

type Preset = 'year' | 'months' | 'last' | 'own';

/** First day of the month before last month's end: "this month and the one before". */
function twoMonths(today: ISODate): ISODate {
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, '0')}-01`;
}

/** The report as rows: the same for the spreadsheet, the printout and the council's records. */
function reportRows(r: CouncilReport): [string, string, number | null][] {
  const rows: [string, string, number | null][] = [];
  for (const f of r.funds) {
    rows.push([f.fund.label, '', null]);
    for (const l of f.income) rows.push(['', `In: ${incomeLabel(l.kind)} (${l.count})`, l.cents]);
    rows.push(['', 'Total in', f.incomeCents]);
    for (const l of f.expenses) rows.push(['', `Out: ${expenseLabel(l.kind)} (${l.count})`, -l.cents]);
    rows.push(['', 'Total out', -f.expenseCents]);
    if (f.transfersCents) rows.push(['', 'Moved from and to other funds', f.transfersCents]);
    rows.push(['', 'Difference', f.netCents]);
    if (f.balanceCents !== null) rows.push(['', 'In the fund at the end', f.balanceCents]);
  }
  return rows;
}

export function ReportTab({ rules, payments, expenses, orgName }: {
  rules: FinanceRules; payments: readonly Payment[]; expenses: readonly Expense[]; orgName: string;
}) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const exportCsv = useCsvExport();
  const mayFile = usePermission('finance.setup');
  const mayFileToo = usePermission('records.edit');
  const today = localISODate();
  const year = fiscalYearOf(today, rules.fiscalYearStartMonth);
  const thisYear = fiscalYearRange(year, rules.fiscalYearStartMonth);
  const lastYear = fiscalYearRange(year - 1, rules.fiscalYearStartMonth);
  const [preset, setPreset] = useState<Preset>('year');
  const [own, setOwn] = useState({ from: thisYear.from, to: today });
  const [printFailed, setPrintFailed] = useState(false);
  const [filing, setFiling] = useState(false);
  const range = { year: { from: thisYear.from, to: today }, months: { from: twoMonths(today), to: today }, last: lastYear, own }[preset];
  const valid = isISODate(range.from) && isISODate(range.to) && range.from <= range.to;
  const report = useMemo(() => (valid ? councilReport({ payments, expenses, rules, ...range }) : null), [payments, expenses, rules, range.from, range.to, valid]);
  const period = valid ? `${formatShortDate(range.from)} to ${formatShortDate(range.to)}` : '';
  const rows = report ? reportRows(report) : [];
  const doc = useMemo(() => report && treasurersDoc(report, { rules, school: orgName, period, madeAt: new Date().toISOString() }), [report, rules, orgName, period]);

  const download = () => report && exportCsv(`treasurers-report-${range.from}-to-${range.to}`, [
    ['Fund', 'Line', 'Amount'], ...rows.map(([a, b, c]): Cell[] => [a, b, c === null ? '' : (c / 100).toFixed(2)]),
    [], ['Account', 'Payments', 'Received'], ...report.accounts.map((a): Cell[] => [a.account, a.count, (a.cents / 100).toFixed(2)]),
    [], ['Not paid yet', 'For', 'Amount'], ...report.unpaid.map((e): Cell[] => [e.payee, expenseLabel(e.kind), (e.amountCents / 100).toFixed(2)]),
  ]);

  const file = async () => {
    if (!report) return;
    setFiling(true);
    const body = [
      ...rows.map(([a, b, c]) => (c === null ? `\n## ${a}\n` : `- ${b}: ${formatCents(c)}`)),
      '\n## Where the money received belongs\n', ...report.accounts.map(a => `- ${a.account}: ${formatCents(a.cents)}`),
      '\n## Bills not paid yet\n', ...(report.unpaid.length ? report.unpaid.map(e => `- ${e.payee}, ${expenseLabel(e.kind)}: ${formatCents(e.amountCents)}`) : ['None.']),
    ].join('\n').trim();
    await save(async () => {
      const saved = await store.collection('documents').insert({ title: `Treasurer’s report, ${period}`, kind: 'report', date: today, body, status: 'final' });
      await recordAudit(store, user, { action: 'create', collection: 'documents', recordId: saved.id, summary: `Filed the treasurer’s report for ${period} in the council’s records.` });
    }, 'Filed under Council records, where the council members can read it.');
    setFiling(false);
  };

  return (
    <div className="space-y-5">
      <PrintStyles size="letter portrait" />
      <div className="card space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField label="Period" value={preset} onChange={e => setPreset(e.target.value as Preset)}>
            <option value="year">This year so far ({fiscalYearLabel(year, rules.fiscalYearStartMonth)})</option>
            <option value="months">This month and last month</option>
            <option value="last">Last year ({fiscalYearLabel(year - 1, rules.fiscalYearStartMonth)})</option>
            <option value="own">Other dates</option>
          </SelectField>
          {preset === 'own' && (
            <>
              <TextField label="From" type="date" value={own.from} onChange={e => setOwn(o => ({ ...o, from: e.target.value }))} />
              <TextField label="To" type="date" value={own.to} onChange={e => setOwn(o => ({ ...o, to: e.target.value }))} error={valid ? undefined : 'Choose a day on or after the first one.'} />
            </>
          )}
        </div>
        {report && (
          <div className="flex flex-wrap gap-2">
            <ReportFiles doc={doc} kinds={['pdf', 'xlsx']} fileName={`treasurers-report-${range.from}-to-${range.to}`} />
            <ExportButton label="CSV file" onClick={download} />
            <button type="button" className="btn-secondary" onClick={() => setPrintFailed(!startPrint())}><Printer className="w-5 h-5" aria-hidden="true" />Print</button>
            {(mayFile || mayFileToo) && <button type="button" className="btn-secondary" disabled={filing} onClick={() => void file()}><FileCheck2 className="w-5 h-5" aria-hidden="true" />File it in the council’s records</button>}
          </div>
        )}
        {printFailed && <p role="alert" className="field-error">Printing could not be started from this button. Use your browser's own Print command instead.</p>}
      </div>
      {report && (
        <>
          {report.funds.map(f => (
            <TableCard key={f.fund.key} id={`fund-${f.fund.key}`} title={f.fund.label} description={period}>
              <table className="min-w-full">
                <caption className="sr-only">{f.fund.label}, {period}</caption>
                <thead className="bg-gray-50"><tr><th scope="col" className={TH}>Line</th><th scope="col" className={`${TH_NUM} hidden sm:table-cell`}>Entries</th><th scope="col" className={TH_NUM}>Amount</th></tr></thead>
                <tbody className="divide-y divide-gray-200">
                  {f.income.map(l => <tr key={l.kind}><td className={TD}>{incomeLabel(l.kind)}</td><td className={`${TD_NUM} hidden sm:table-cell`}>{l.count}</td><td className={TD_NUM}>{formatCents(l.cents)}</td></tr>)}
                  <tr className="font-semibold bg-gray-50"><td className={TD}>Total in</td><td className="hidden sm:table-cell" /><td className={TD_NUM}>{formatCents(f.incomeCents)}</td></tr>
                  {f.expenses.map(l => <tr key={l.kind}><td className={TD}>{expenseLabel(l.kind)}</td><td className={`${TD_NUM} hidden sm:table-cell`}>{l.count}</td><td className={TD_NUM}>{formatCents(-l.cents)}</td></tr>)}
                  <tr className="font-semibold bg-gray-50"><td className={TD}>Total out</td><td className="hidden sm:table-cell" /><td className={TD_NUM}>{formatCents(-f.expenseCents)}</td></tr>
                  {f.transfersCents !== 0 && <tr><td className={TD}>Moved from and to other funds</td><td className="hidden sm:table-cell" /><td className={TD_NUM}>{formatCents(f.transfersCents)}</td></tr>}
                  <tr className="font-bold"><td className={TD}>Difference</td><td className="hidden sm:table-cell" /><td className={TD_NUM}>{formatCents(f.netCents)}</td></tr>
                  <tr className="font-bold"><td className={TD}>In the fund at the end</td><td className="hidden sm:table-cell" /><td className={TD_NUM}>{f.balanceCents === null ? <span className="font-normal whitespace-normal">No opening balance entered</span> : formatCents(f.balanceCents)}</td></tr>
                </tbody>
              </table>
            </TableCard>
          ))}
          <TableCard id="fund-accounts" title="Where the money received belongs" description="By the bank account named for each fund or way of paying.">
            {report.accounts.length === 0 ? <p className="px-4 pb-4">Nothing was received in this period.</p> : (
              <table className="min-w-full">
                <caption className="sr-only">Money received, by account</caption>
                <thead className="bg-gray-50"><tr><th scope="col" className={TH}>Account</th><th scope="col" className={TH_NUM}>Payments</th><th scope="col" className={TH_NUM}>Received</th></tr></thead>
                <tbody className="divide-y divide-gray-200">{report.accounts.map(a => <tr key={a.account}><td className={TD}>{a.account}</td><td className={TD_NUM}>{a.count}</td><td className={TD_NUM}>{formatCents(a.cents)}</td></tr>)}</tbody>
              </table>
            )}
          </TableCard>
          <TableCard id="fund-unpaid" title={`Bills not paid yet (${formatCents(report.unpaidCents)})`} description="Not part of the totals above.">
            {report.unpaid.length === 0 ? <p className="px-4 pb-4">None.</p> : (
              <table className="min-w-full">
                <caption className="sr-only">Bills not paid yet</caption>
                <thead className="bg-gray-50"><tr><th scope="col" className={TH}>To</th><th scope="col" className={TH}>For</th><th scope="col" className={TH}>Fund</th><th scope="col" className={TH_NUM}>Amount</th></tr></thead>
                <tbody className="divide-y divide-gray-200">
                  {report.unpaid.map(e => (
                    <tr key={e.id}><td className={TD}>{e.payee}</td><td className={TD}>{expenseLabel(e.kind)}</td>
                      <td className={TD}>{rules.funds.find(f => f.key === fundOfExpense(e, rules))?.label}</td><td className={TD_NUM}>{formatCents(e.amountCents)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </TableCard>
          <Notice>Money counts on the day it was received or paid. Refunds and corrections are taken off. This is a summary of what is recorded in Schola, not of the bank statement.</Notice>
          <div className={`${PRINT_DOC_CLASS} hidden print:block text-[11pt]`} data-testid="print-document">
            <h1 className="text-[16pt] font-bold">{orgName}</h1>
            <h2 className="text-[13pt] mb-3">Treasurer’s report, {period}</h2>
            <table className="w-full border-collapse">
              <tbody>
                {rows.map(([a, b, c], i) => (c === null
                  ? <tr key={i}><th colSpan={2} className="text-left pt-3 text-[12pt] border-b border-black">{a}</th></tr>
                  : <tr key={i} className={b.startsWith('In:') || b.startsWith('Out:') ? '' : 'font-bold'}><td className="py-0.5">{b}</td><td className="text-right">{formatCents(c)}</td></tr>))}
                <tr><th colSpan={2} className="text-left pt-3 text-[12pt] border-b border-black">Where the money received belongs</th></tr>
                {report.accounts.map(a => <tr key={a.account}><td>{a.account}</td><td className="text-right">{formatCents(a.cents)}</td></tr>)}
                <tr><th colSpan={2} className="text-left pt-3 text-[12pt] border-b border-black">Bills not paid yet</th></tr>
                {report.unpaid.length === 0 ? <tr><td>None</td><td /></tr> : report.unpaid.map(e => <tr key={e.id}><td>{e.payee}, {expenseLabel(e.kind)}</td><td className="text-right">{formatCents(e.amountCents)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
