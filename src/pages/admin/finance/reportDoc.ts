/** The treasurer's report as a document for the PDF and Excel files. */
import { fundOfExpense, type CouncilReport } from '../../../core/finance';
import type { ExpenseKind, FinanceRules, PaymentKind } from '../../../core/model';
import type { CellValue, ReportDoc } from '../../../core/reports/types';
import { EXPENSE_KIND_LABELS, KIND_LABELS } from '../payments/paymentText';

export const incomeLabel = (k: string) => KIND_LABELS[k as PaymentKind] ?? k;
export const expenseLabel = (k: string) => EXPENSE_KIND_LABELS[k as ExpenseKind] ?? k;

export function treasurersDoc(r: CouncilReport, { rules, school, period, madeAt }: { rules: FinanceRules; school: string; period: string; madeAt: string }): ReportDoc {
  const funds = r.funds.map(f => f.fund.label);
  const sum = (pick: (f: CouncilReport['funds'][number]) => number) => r.funds.reduce((n, f) => n + pick(f), 0);
  // One fund without an opening balance leaves the sum of all of them unknown.
  const balance = r.funds.every(f => f.balanceCents !== null) ? sum(f => f.balanceCents ?? 0) : null;
  const moved = r.funds.some(f => f.transfersCents !== 0);
  return {
    title: 'Treasurer’s report',
    school,
    covers: [period],
    figures: [
      { label: 'Money in', value: r.incomeCents, type: 'money' },
      { label: 'Money out', value: r.expenseCents, type: 'money' },
      { label: 'Difference', value: r.incomeCents - r.expenseCents, type: 'money' },
      { label: 'Bills not paid yet', value: r.unpaidCents, type: 'money' },
    ],
    sections: [
      {
        title: 'The funds side by side',
        charts: [{
          kind: 'column', type: 'money', title: 'Money in and out of each fund', categories: funds,
          series: [{ name: 'In', values: r.funds.map(f => f.incomeCents) }, { name: 'Out', values: r.funds.map(f => f.expenseCents) }],
          summary: `Money in and out of ${r.funds.length === 1 ? 'one fund' : `${r.funds.length} funds`}, ${period}.`,
        }],
        table: {
          columns: [
            { key: 'fund', label: 'Fund', type: 'text' }, { key: 'in', label: 'In', type: 'money', adds: true }, { key: 'out', label: 'Out', type: 'money', adds: true },
            ...(moved ? [{ key: 'moved', label: 'Moved from and to other funds', type: 'money' as const, adds: true }] : []),
            { key: 'net', label: 'Difference', type: 'money', adds: true }, { key: 'balance', label: 'In the fund at the end', type: 'money', adds: true },
          ],
          rows: r.funds.map(f => [f.fund.label, f.incomeCents, f.expenseCents, ...(moved ? [f.transfersCents] : []), f.netCents, f.balanceCents]),
          total: ['Total', r.incomeCents, r.expenseCents, ...(moved ? [sum(f => f.transfersCents)] : []), sum(f => f.netCents), balance],
        },
      },
      ...r.funds.map(f => ({
        title: f.fund.label,
        empty: 'Nothing was received or paid in this period.',
        table: {
          columns: [
            { key: 'way', label: 'In or out', type: 'text' as const }, { key: 'kind', label: 'What for', type: 'text' as const },
            { key: 'count', label: 'Entries', type: 'count' as const }, { key: 'amount', label: 'Amount', type: 'money' as const, adds: true },
          ],
          rows: [
            ...f.income.map((l): CellValue[] => ['In', incomeLabel(l.kind), l.count, l.cents]),
            ...f.expenses.map((l): CellValue[] => ['Out', expenseLabel(l.kind), l.count, -l.cents]),
            ...(f.transfersCents ? [['Moved', 'From and to other funds', null, f.transfersCents] as CellValue[]] : []),
          ],
          total: ['Difference', null, null, f.netCents],
        },
      })),
      {
        title: 'Where the money received belongs',
        note: 'By the bank account named for each fund or way of paying.',
        empty: 'Nothing was received in this period.',
        table: {
          columns: [{ key: 'account', label: 'Account', type: 'text' }, { key: 'count', label: 'Payments', type: 'count', adds: true }, { key: 'cents', label: 'Received', type: 'money', adds: true }],
          rows: r.accounts.map(a => [a.account, a.count, a.cents]),
          total: ['Total', r.accounts.reduce((n, a) => n + a.count, 0), r.accounts.reduce((n, a) => n + a.cents, 0)],
        },
      },
      {
        title: 'Bills not paid yet',
        note: 'Not part of the totals above.',
        empty: 'None.',
        table: {
          columns: [{ key: 'payee', label: 'To', type: 'text' }, { key: 'kind', label: 'For', type: 'text' }, { key: 'fund', label: 'Fund', type: 'text' }, { key: 'cents', label: 'Amount', type: 'money', adds: true }],
          rows: r.unpaid.map(e => [e.payee, expenseLabel(e.kind), rules.funds.find(f => f.key === fundOfExpense(e, rules))?.label ?? null, e.amountCents]),
          total: ['Total', null, null, r.unpaidCents],
        },
      },
    ],
    notes: [
      'Money counts on the day it was received or paid. Refunds and corrections are taken off. This is a summary of what is recorded in Schola, not of the bank statement.',
      ...(r.funds.some(f => f.balanceCents === null) ? ['Where no amount is shown as in the fund at the end, no opening balance was entered for that fund.'] : []),
    ],
    madeAt,
  };
}
